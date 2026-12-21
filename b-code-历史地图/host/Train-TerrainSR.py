"""Train the production 1-Step Feedforward Terrain SR checkpoint (feedforward-sr-v1.pt).

Trains a Norm-free UNet on 120 m elevation and residual targets with a
normal-space multiscale PatchGAN and local energy statistics.
"""

import argparse
import os
from pathlib import Path
import random
import sys
import time

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.data import Dataset, DataLoader

from terrain_sr_model import (
    CleanFastTerrainSR,
    GPUFeatureExtractor,
    MODEL_VERSION,
    PIXEL_M,
    TILE_SIDE,
)

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(os.environ.get("NOMOS_DATA_DIR") or (ROOT.parent / "2026-050-NomosData" / "b-Data"))
DEFAULT_OUTPUT = DATA / "高程预测" / "models" / "feedforward-sr-v1.pt"


class PatchDiscriminator(nn.Module):
    def __init__(self, in_ch: int = 6):
        super().__init__()
        self.net = nn.Sequential(
            nn.utils.spectral_norm(nn.Conv2d(in_ch, 48, 4, stride=2, padding=1)), nn.LeakyReLU(0.2, True),
            nn.utils.spectral_norm(nn.Conv2d(48, 96, 4, stride=2, padding=1)), nn.LeakyReLU(0.2, True),
            nn.utils.spectral_norm(nn.Conv2d(96, 192, 4, stride=2, padding=1)), nn.LeakyReLU(0.2, True),
            nn.utils.spectral_norm(nn.Conv2d(192, 192, 3, stride=1, padding=1)), nn.LeakyReLU(0.2, True),
            nn.utils.spectral_norm(nn.Conv2d(192, 1, 3, stride=1, padding=1)),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x)


def grad_xy(t: torch.Tensor):
    dx = F.pad(t[:, :, :, 1:] - t[:, :, :, :-1], (0, 1, 0, 0), mode="replicate")
    dy = F.pad(t[:, :, 1:, :] - t[:, :, :-1, :], (0, 0, 0, 1), mode="replicate")
    return dx, dy


def build_disc_input(baseline: torch.Tensor, detail: torch.Tensor) -> torch.Tensor:
    elev = baseline + detail
    ex, ey = grad_xy(elev / PIXEL_M)
    nx, ny = -ex * 2.6, -ey * 2.6
    inv = torch.rsqrt(nx * nx + ny * ny + 1.0)
    nx, ny = nx * inv, ny * inv
    dx, dy = grad_xy(detail / 25.0)
    bx, by = grad_xy(baseline / PIXEL_M)
    bslope = torch.sqrt(bx * bx + by * by + 1e-6) * 5.0
    return torch.cat([nx, ny, detail / 35.0, dx * 2.0, dy * 2.0, bslope], dim=1)


class CachedTileDataset(Dataset):
    def __init__(self, items):
        self.items = items

    def __len__(self):
        return len(self.items)

    def __getitem__(self, idx):
        b, t, tx, ty = self.items[idx]
        k = random.randint(0, 3)
        if random.random() < 0.5:
            b = b[:, ::-1].copy()
            t = t[:, ::-1].copy()
        if k > 0:
            b = np.rot90(b, k).copy()
            t = np.rot90(t, k).copy()
        # Random relief/slope scaling (0.6x - 2.4x) + elevation shift so the model generalizes
        # uniformly from gentle hills (Appalachia) to steep alpine peaks (Alps/Himalayas).
        if random.random() < 0.75:
            scale = random.uniform(0.65, 2.4)
            mean_b = float(b.mean())
            b = mean_b + (b - mean_b) * scale
            t = np.clip(t * min(scale, 1.75), -70.0, 70.0)
            b = np.maximum(b, 85.0) if mean_b > 120.0 else b
        gx0 = tx * TILE_SIDE
        gy0 = -(ty + 1) * TILE_SIDE
        flip = np.array([1.0 if random.random() < 0.5 else -1.0 for _ in range(4)], dtype=np.float32)
        return (
            torch.from_numpy(b[None]),
            torch.from_numpy(t[None]),
            torch.tensor([gx0, gy0], dtype=torch.int64),
            torch.from_numpy(flip),
        )


def collect_tiles(cache_root: Path):
    """Deduplicate cached 120 m tiles across generations, keeping rich topography."""
    seen = {}
    for directory in sorted(cache_root.iterdir()):
        if not directory.is_dir():
            continue
        for f in directory.glob("*-120m.bin"):
            stem = f.name[:-len("-120m.bin")]
            try:
                tx, ty = map(int, stem.split("_"))
            except ValueError:
                continue
            arr = np.fromfile(f, dtype="<f4")
            if arr.size != TILE_SIDE * TILE_SIDE * 2:
                continue
            arr = arr.reshape(TILE_SIDE, TILE_SIDE, 2)
            detail = arr[..., 1]
            if not np.isfinite(arr).all():
                continue
            rms = float(np.sqrt(np.mean(detail ** 2)))
            if rms < 2.0 and random.random() > 0.05:
                continue
            baseline = (arr[..., 0] - detail).astype(np.float32)
            key = (tx, ty)
            if key not in seen or rms > seen[key][0]:
                seen[key] = (rms, baseline, detail.astype(np.float32), tx, ty)
    items = []
    for rms, b, d, tx, ty in seen.values():
        items.append((b, d, tx, ty))
        if rms >= 18.0:
            items.append((b, d, tx, ty))  # Oversample steep alpine topography
    return items


def train(args):
    torch.backends.cudnn.benchmark = True
    torch.manual_seed(args.seed)
    np.random.seed(args.seed)
    random.seed(args.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    items = collect_tiles(args.cache_root)
    if len(items) < 32:
        raise RuntimeError(f"Need at least 32 cached 120 m tiles to train, found {len(items)}")
    print(f"Training CleanFastTerrainSR on {len(items)} tiles ({device}) for {args.epochs} epochs...", flush=True)

    feat_net = GPUFeatureExtractor().to(device)
    model = CleanFastTerrainSR(in_ch=10, base=32).to(device)
    disc_fine = PatchDiscriminator().to(device)
    disc_coarse = PatchDiscriminator().to(device)

    opt_g = torch.optim.AdamW(model.parameters(), lr=2.5e-4, betas=(0.0, 0.99), weight_decay=1e-4)
    opt_d = torch.optim.AdamW(
        list(disc_fine.parameters()) + list(disc_coarse.parameters()),
        lr=2.5e-4, betas=(0.0, 0.99), weight_decay=1e-4,
    )
    loader = DataLoader(CachedTileDataset(items), batch_size=args.batch_size, shuffle=True, num_workers=0, drop_last=True)

    t0 = time.perf_counter()
    for epoch in range(1, args.epochs + 1):
        model.train(); disc_fine.train(); disc_coarse.train()
        d_sum = g_sum = rms_sum = 0.0
        steps = 0
        for baseline, target, origin_xy, flip in loader:
            baseline = baseline.to(device, non_blocking=True)
            target = target.to(device, non_blocking=True)
            origin_xy = origin_xy.to(device, non_blocking=True)
            flip = flip.to(device, non_blocking=True)

            with torch.no_grad():
                feats, gate = feat_net(baseline, origin_xy, flip)
                fake = model(feats, gate)

            real_in = build_disc_input(baseline, target)
            fake_in = build_disc_input(baseline, fake)
            loss_d = (
                F.relu(1.0 - disc_fine(real_in)).mean() + F.relu(1.0 + disc_fine(fake_in)).mean() +
                F.relu(1.0 - disc_coarse(F.avg_pool2d(real_in, 2))).mean() +
                F.relu(1.0 + disc_coarse(F.avg_pool2d(fake_in, 2))).mean()
            ) * 0.25
            opt_d.zero_grad(set_to_none=True)
            loss_d.backward()
            opt_d.step()

            pred = model(feats, gate)
            pred_in = build_disc_input(baseline, pred)
            loss_adv = -0.5 * (disc_fine(pred_in).mean() + disc_coarse(F.avg_pool2d(pred_in, 2)).mean())

            pdx, pdy = grad_xy(pred)
            tdx, tdy = grad_xy(target)
            p_rms = torch.sqrt(pred.square().mean(dim=(2, 3)) + 1e-4)
            t_rms = torch.sqrt(target.square().mean(dim=(2, 3)) + 1e-4)
            pg_rms = torch.sqrt((pdx.square() + pdy.square()).mean(dim=(2, 3)) + 1e-4)
            tg_rms = torch.sqrt((tdx.square() + tdy.square()).mean(dim=(2, 3)) + 1e-4)
            p_var = F.avg_pool2d(pred.square(), 16, 16) - F.avg_pool2d(pred, 16, 16).square()
            t_var = F.avg_pool2d(target.square(), 16, 16) - F.avg_pool2d(target, 16, 16).square()
            loss_stat = (
                F.l1_loss(p_rms, t_rms) * 0.08 +
                F.l1_loss(pg_rms, tg_rms) * 0.15 +
                F.l1_loss(torch.sqrt(p_var.clamp_min(1e-4)), torch.sqrt(t_var.clamp_min(1e-4))) * 0.06
            )
            loss_g = loss_adv + loss_stat
            opt_g.zero_grad(set_to_none=True)
            loss_g.backward()
            opt_g.step()

            d_sum += loss_d.item(); g_sum += loss_adv.item(); rms_sum += p_rms.mean().item(); steps += 1
        if epoch in (1, 15, 30, 45, args.epochs):
            print(f"Epoch {epoch:02d}/{args.epochs} | D={d_sum/steps:.3f} | G={g_sum/steps:.3f} | rms={rms_sum/steps:.1f}m | {time.perf_counter()-t0:.1f}s", flush=True)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    state_fp16 = {k: v.detach().cpu().half() for k, v in model.state_dict().items()}
    tmp = args.output.with_suffix(".pt.tmp")
    torch.save({
        "version": MODEL_VERSION,
        "arch": "CleanFastTerrainSR",
        "in_ch": 10,
        "base": 32,
        "pixel_m": PIXEL_M,
        "train_tiles": len(items),
        "epochs": args.epochs,
        "state_dict": state_fp16,
    }, tmp)
    tmp.replace(args.output)
    size_mb = args.output.stat().st_size / (1024 ** 2)
    print(f"Saved production checkpoint to {args.output} ({size_mb:.2f} MiB)", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache-root", type=Path, required=True,
                        help="Root containing subdirectories of interleaved 120 m elevation/residual training tiles")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--epochs", type=int, default=65)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--seed", type=int, default=47)
    train(parser.parse_args())


if __name__ == "__main__":
    sys.path.insert(0, str(ROOT.parent / '2026-052-NomosCore/b-缓存库'))
    import nomos_cache as cache
    with cache.tool_environment():
        main()
