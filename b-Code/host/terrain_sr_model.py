"""1-Step Feedforward Terrain Super-Resolution model (GPU-fused preprocessing + Norm-free UNet).

Shared by training (Train-TerrainSR.py) and live CUDA Graph inference (Terrain-Prediction.py).
"""

import torch
import torch.nn as nn
import torch.nn.functional as F

MODEL_VERSION = 1
TILE_SIDE = 128
TILE_PAD = 16
PIXEL_M = 120.0


def _gauss_kernel_1d(sigma: float, radius: int) -> torch.Tensor:
    x = torch.arange(-radius, radius + 1, dtype=torch.float32)
    k = torch.exp(-0.5 * (x / sigma) ** 2)
    return k / k.sum()


class GPUFeatureExtractor(nn.Module):
    """100% GPU-fused feature extraction, 4-octave world-space value noise, and physical gate."""

    def __init__(self):
        super().__init__()
        k6 = _gauss_kernel_1d(6.0, 12)
        k18 = _gauss_kernel_1d(18.0, 24)
        k25 = _gauss_kernel_1d(2.5, 5)
        k15 = _gauss_kernel_1d(1.5, 3)
        self.register_buffer("k6_h", k6.view(1, 1, 1, -1))
        self.register_buffer("k6_v", k6.view(1, 1, -1, 1))
        self.register_buffer("k18_h", k18.view(1, 1, 1, -1))
        self.register_buffer("k18_v", k18.view(1, 1, -1, 1))
        self.register_buffer("k25_h", k25.view(1, 1, 1, -1))
        self.register_buffer("k25_v", k25.view(1, 1, -1, 1))
        self.register_buffer("k15_h", k15.view(1, 1, 1, -1))
        self.register_buffer("k15_v", k15.view(1, 1, -1, 1))
        lap = torch.tensor([[0.0, 1.0, 0.0], [1.0, -4.0, 1.0], [0.0, 1.0, 0.0]], dtype=torch.float32)
        self.register_buffer("lap_k", lap.view(1, 1, 3, 3))

    @staticmethod
    def _sep_blur(x: torch.Tensor, kh: torch.Tensor, kv: torch.Tensor) -> torch.Tensor:
        r = kh.shape[-1] // 2
        x = F.conv2d(F.pad(x, (r, r, 0, 0), mode="replicate"), kh)
        return F.conv2d(F.pad(x, (0, 0, r, r), mode="replicate"), kv)

    @staticmethod
    def _smoothstep(val: torch.Tensor, lo: float, hi: float) -> torch.Tensor:
        w = ((val - lo) / (hi - lo)).clamp_(0.0, 1.0)
        return w * w * (3.0 - 2.0 * w)

    @staticmethod
    def _value_noise_gpu(gx: torch.Tensor, gy: torch.Tensor, cell_px: float, seed: int) -> torch.Tensor:
        fx = gx / cell_px
        fy = gy / cell_px
        ix = torch.floor(fx).to(torch.int64)
        iy = torch.floor(fy).to(torch.int64)
        ux = fx - ix.to(fx.dtype)
        uy = fy - iy.to(fy.dtype)
        sx = ux * ux * ux * (ux * (ux * 6.0 - 15.0) + 10.0)
        sy = uy * uy * uy * (uy * (uy * 6.0 - 15.0) + 10.0)

        def hash2(x: torch.Tensor, y: torch.Tensor) -> torch.Tensor:
            h = (x * 374761393 + y * 668265263 + seed * 1442695041) & 0xFFFFFFFF
            h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
            h = (h ^ (h >> 16)) & 0xFFFFFFFF
            return h.to(gx.dtype) * (2.0 / 4294967295.0) - 1.0

        n00 = hash2(ix, iy)
        n10 = hash2(ix + 1, iy)
        n01 = hash2(ix, iy + 1)
        n11 = hash2(ix + 1, iy + 1)
        nx0 = n00 + (n10 - n00) * sx
        nx1 = n01 + (n11 - n01) * sx
        return nx0 + (nx1 - nx0) * sy

    def forward(self, baseline: torch.Tensor, origin_xy: torch.Tensor, noise_flip: torch.Tensor | None = None):
        """
        baseline: (B, 1, H, W) elevation in metres
        origin_xy: (B, 2) int64 global pixel origin [gx0, gy0]
        """
        dtype = baseline.dtype
        B, _, H, W = baseline.shape
        device = baseline.device
        k6h, k6v = self.k6_h.to(dtype), self.k6_v.to(dtype)
        k18h, k18v = self.k18_h.to(dtype), self.k18_v.to(dtype)
        k25h, k25v = self.k25_h.to(dtype), self.k25_v.to(dtype)
        k15h, k15v = self.k15_h.to(dtype), self.k15_v.to(dtype)
        lapk = self.lap_k.to(dtype)

        # Elevation-invariant multi-scale relative topography with smooth asinh compression (no OOD clamp!)
        smooth6 = self._sep_blur(baseline, k6h, k6v)
        smooth18 = self._sep_blur(baseline, k18h, k18v)
        rel_local = torch.asinh((baseline - smooth6) * (1.0 / 120.0))
        rel_macro = torch.asinh((baseline - smooth18) * (1.0 / 320.0))

        b_pad = F.pad(baseline, (1, 1, 1, 1), mode="replicate")
        gx = (b_pad[:, :, 1:-1, 2:] - b_pad[:, :, 1:-1, :-2]) * (0.5 / PIXEL_M)
        gy = (b_pad[:, :, 2:, 1:-1] - b_pad[:, :, :-2, 1:-1]) * (0.5 / PIXEL_M)
        slope = torch.sqrt(gx * gx + gy * gy + 1e-8)

        b15 = self._sep_blur(baseline, k15h, k15v)
        lap = torch.asinh(F.conv2d(F.pad(b15, (1, 1, 1, 1), mode="replicate"), lapk) * 0.04)

        ax_x = torch.arange(W, device=device, dtype=torch.float32).view(1, 1, 1, W) + origin_xy[:, 0].to(torch.float32).view(B, 1, 1, 1)
        ax_y = torch.arange(H, device=device, dtype=torch.float32).view(1, 1, H, 1) + origin_xy[:, 1].to(torch.float32).view(B, 1, 1, 1)
        n1 = self._value_noise_gpu(ax_x, ax_y, 24.0, 101).to(dtype)
        n2 = self._value_noise_gpu(ax_x, ax_y, 12.0, 202).to(dtype)
        n3 = self._value_noise_gpu(ax_x, ax_y, 6.0, 303).to(dtype)
        n4 = self._value_noise_gpu(ax_x, ax_y, 3.0, 404).to(dtype)
        if noise_flip is not None:
            n1 = n1 * noise_flip[:, 0:1, None, None].to(dtype)
            n2 = n2 * noise_flip[:, 1:2, None, None].to(dtype)
            n3 = n3 * noise_flip[:, 2:3, None, None].to(dtype)
            n4 = n4 * noise_flip[:, 3:4, None, None].to(dtype)

        feats = torch.cat([
            rel_local,
            rel_macro,
            torch.asinh(gx * 6.0),
            torch.asinh(gy * 6.0),
            torch.asinh(slope * 6.0),
            lap, n1, n2, n3, n4,
        ], dim=1)

        # Physical gate: smooth fade on flat plains & near sea level, gentle foothill allowance
        b25 = self._sep_blur(baseline, k25h, k25v)
        b25p = F.pad(b25, (1, 1, 1, 1), mode="replicate")
        sgx = (b25p[:, :, 1:-1, 2:] - b25p[:, :, 1:-1, :-2]) * (0.5 / PIXEL_M)
        sgy = (b25p[:, :, 2:, 1:-1] - b25p[:, :, :-2, 1:-1]) * (0.5 / PIXEL_M)
        terrain_gate = self._smoothstep(torch.sqrt(sgx * sgx + sgy * sgy + 1e-8), 0.004, 0.038)
        land_gate = self._smoothstep(baseline, 10.0, 75.0)
        b_pad5 = F.pad(baseline, (5, 5, 5, 5), mode="replicate")
        local_max = F.max_pool2d(b_pad5, kernel_size=11, stride=1)
        local_min = -F.max_pool2d(-b_pad5, kernel_size=11, stride=1)
        amp_cap = ((local_max - local_min) * 0.45).clamp_max(70.0)
        gate = terrain_gate * land_gate * amp_cap
        return feats, gate


class FastResBlock(nn.Module):
    """Stable GroupNorm + SiLU Residual Block (matches the verified Model B v2 quality)."""

    def __init__(self, ch: int):
        super().__init__()
        self.net = nn.Sequential(
            nn.Conv2d(ch, ch, 3, padding=1, padding_mode="reflect"),
            nn.GroupNorm(8, ch),
            nn.SiLU(inplace=True),
            nn.Conv2d(ch, ch, 3, padding=1, padding_mode="reflect"),
            nn.GroupNorm(8, ch),
        )
        self.act = nn.SiLU(inplace=True)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.act(x + self.net(x))


class CleanFastTerrainSR(nn.Module):
    """Verified 1-Step Multi-Scale Residual UNet (~1.34M params, 2.68 MB FP16)."""

    def __init__(self, in_ch: int = 10, base: int = 32):
        super().__init__()
        self.stem = nn.Sequential(
            nn.Conv2d(in_ch, base, 3, padding=1, padding_mode="reflect"),
            nn.SiLU(inplace=True),
        )
        self.e1 = FastResBlock(base)
        self.d1 = nn.Conv2d(base, base * 2, 3, stride=2, padding=1)
        self.e2 = FastResBlock(base * 2)
        self.d2 = nn.Conv2d(base * 2, base * 3, 3, stride=2, padding=1)
        self.e3 = FastResBlock(base * 3)
        self.d3 = nn.Conv2d(base * 3, base * 4, 3, stride=2, padding=1)
        self.mid = nn.Sequential(FastResBlock(base * 4), FastResBlock(base * 4))

        self.u3 = nn.Conv2d(base * 4 + base * 3, base * 3, 1)
        self.r3 = FastResBlock(base * 3)
        self.u2 = nn.Conv2d(base * 3 + base * 2, base * 2, 1)
        self.r2 = FastResBlock(base * 2)
        self.u1 = nn.Conv2d(base * 2 + base, base, 1)
        self.r1 = FastResBlock(base)

        self.head = nn.Sequential(
            nn.Conv2d(base, base, 3, padding=1, padding_mode="reflect"),
            nn.SiLU(inplace=True),
            nn.Conv2d(base, 1, 1),
        )

    def forward(self, x: torch.Tensor, amp_gate: torch.Tensor) -> torch.Tensor:
        s1 = self.e1(self.stem(x))
        s2 = self.e2(self.d1(s1))
        s3 = self.e3(self.d2(s2))
        m = self.mid(self.d3(s3))
        h = self.r3(self.u3(torch.cat([F.interpolate(m, size=s3.shape[-2:], mode="bilinear", align_corners=False), s3], 1)))
        h = self.r2(self.u2(torch.cat([F.interpolate(h, size=s2.shape[-2:], mode="bilinear", align_corners=False), s2], 1)))
        h = self.r1(self.u1(torch.cat([F.interpolate(h, size=s1.shape[-2:], mode="bilinear", align_corners=False), s1], 1)))
        raw = torch.tanh(self.head(h)) * amp_gate
        low = F.avg_pool2d(raw, kernel_size=15, stride=1, padding=7)
        return (raw - low).clamp(-70.0, 70.0)


class FusedTerrainSR(nn.Module):
    """Single GPU module for CUDA Graph capture: padded 120 m baseline -> cropped interleaved [elev, detail]."""

    def __init__(self, feat_net: GPUFeatureExtractor, sr_net: CleanFastTerrainSR, pad: int = TILE_PAD):
        super().__init__()
        self.feat_net = feat_net
        self.sr_net = sr_net
        self.pad = pad

    def forward(self, baseline_padded: torch.Tensor, origin_xy: torch.Tensor) -> torch.Tensor:
        feats, gate = self.feat_net(baseline_padded, origin_xy)
        detail = self.sr_net(feats, gate)
        p = self.pad
        if p > 0:
            base_c = baseline_padded[:, 0, p:-p, p:-p]
            det_c = detail[:, 0, p:-p, p:-p]
        else:
            base_c = baseline_padded[:, 0]
            det_c = detail[:, 0]
        return torch.stack((base_c + det_c, det_c), dim=-1).float()


class FusedGPU60mPipeline(nn.Module):
    """Full-GPU end-to-end 120 m macro-tile pipeline for single CUDA Graph capture:
    96x96 native DEM patch -> GPU stereographic inverse projection + bicubic sampling
    -> 46.08 km (384x384 @ 120 m) 1-Step AI UNet -> 30.72 km (256x256 @ 120 m) pure AI output.
    """

    def __init__(
        self,
        feat_net: GPUFeatureExtractor,
        sr_net: CleanFastTerrainSR,
        earth_radius: float,
        source_spacing: float,
        lat_min: float,
        lat_max: float,
        tile_side_120: int = 256,
        context_pad_120: int = 64,
        patch_size: int = 96,
    ):
        super().__init__()
        self.feat_net = feat_net
        self.sr_net = sr_net
        self.earth_radius = float(earth_radius)
        self.source_spacing = float(source_spacing)
        self.lat_min = float(lat_min)
        self.lat_max = float(lat_max)
        self.tile_side_120 = int(tile_side_120)
        self.context_pad_120 = int(context_pad_120)
        self.patch_size = int(patch_size)
        self.register_buffer(
            "ax120",
            torch.arange(self.tile_side_120 + 2 * self.context_pad_120, dtype=torch.float32) - self.context_pad_120 + 0.5,
        )

    def _sample_patch(
        self,
        patch: torch.Tensor,
        params: torch.Tensor,
        east_local: torch.Tensor,
        north_local: torch.Tensor,
    ) -> torch.Tensor:
        B = patch.shape[0]
        x = east_local + params[:, 2].view(B, 1, 1)
        y = north_local + params[:, 3].view(B, 1, 1)
        inv_4r2 = 1.0 / (4.0 * self.earth_radius * self.earth_radius)
        r2 = (x * x + y * y) * inv_4r2
        denom = 1.0 + r2
        cosine = (1.0 - r2) / denom
        scale = 1.0 / (self.earth_radius * denom)
        sin_o = params[:, 6].view(B, 1, 1)
        cos_o = params[:, 7].view(B, 1, 1)
        lat = torch.rad2deg(torch.asin((cosine * sin_o + y * scale * cos_o).clamp(-1.0, 1.0)))
        lon = torch.rad2deg(params[:, 0].view(B, 1, 1) + torch.atan2(x * scale, cosine * cos_o - y * scale * sin_o))
        lat = lat.clamp(self.lat_min, self.lat_max)
        src_x = (lon + 180.0) / self.source_spacing - 0.5 - params[:, 5].view(B, 1, 1)
        src_y = (90.0 - lat) / self.source_spacing - 0.5 - params[:, 4].view(B, 1, 1)
        norm = 2.0 / float(self.patch_size - 1)
        grid = torch.stack((src_x * norm - 1.0, src_y * norm - 1.0), dim=-1)
        return F.grid_sample(patch, grid, mode="bicubic", padding_mode="border", align_corners=True)

    def forward(self, patch: torch.Tensor, params: torch.Tensor, origin_120: torch.Tensor) -> torch.Tensor:
        p = self.context_pad_120
        # 1) GPU stereographic inverse projection + bicubic resampling (384x384 @ 120 m = 46.08 km context)
        e120 = (self.ax120 * 120.0).view(1, 1, -1)
        n120 = (-(self.ax120) * 120.0).view(1, -1, 1)
        base_120 = self._sample_patch(patch, params, e120, n120)

        # 2) Pure 1-Step AI UNet inference (FP16 NHWC, zero synthetic noise overlay)
        dtype = next(self.sr_net.parameters()).dtype
        feats, gate_120 = self.feat_net(base_120.to(dtype), origin_120)
        detail_120 = self.sr_net(feats, gate_120).float()

        # 3) Crop exact 256x256 center (30.72 km x 30.72 km @ 120 m)
        base_c = base_120[:, 0, p:-p, p:-p]
        det_c = detail_120[:, 0, p:-p, p:-p]
        return torch.stack((base_c + det_c, det_c), dim=-1).float()
