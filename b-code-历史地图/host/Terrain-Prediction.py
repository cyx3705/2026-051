"""1-Step Feedforward Terrain Super-Resolution worker and preview generator.

A GPU-fused, CUDA-Graph-captured residual UNet serves 120 m terrain tiles
over binary IPC.
"""

import argparse
from contextlib import contextmanager, redirect_stdout
import hashlib
import json
import math
import os
from pathlib import Path
import struct
import sys
from tempfile import NamedTemporaryFile
import time

import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[3]/"2026-052-NomosCore/b-code-图引擎/scripts"))
from nomos_fields import FieldPath, NativeTiles, cache

from terrain_cuda_runtime import install_windows_cuda
from terrain_sr_model import (
    CleanFastTerrainSR,
    FusedGPU60mPipeline,
    FusedTerrainSR,
    GPUFeatureExtractor,
    MODEL_VERSION,
    PIXEL_M as FINE_PIXEL_M,
    TILE_PAD,
    TILE_SIDE,
)


@contextmanager
def pack_writer(path: Path):
    with NamedTemporaryFile(dir=path.parent, prefix=path.name + '.', suffix='.tmp', delete=False) as out:
        temporary = Path(out.name)
    try:
        with temporary.open('wb') as out:
            yield out
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


ROOT = Path(__file__).resolve().parents[2]
DATA = Path(os.environ.get('NOMOS_DATA_DIR') or (ROOT.parent / '2026-050-NomosData' / 'b-Data'))
PREVIEW_ROOT = DATA / '高程预测'
DEFAULT_CHECKPOINT = PREVIEW_ROOT / 'models' / 'feedforward-sr-v1.pt'
METRES_PER_DEGREE = math.pi * 6378137 / 180
TILE = 256
GRAPH_BUCKETS = (1, 4)


class NativeHeight:
    def __init__(self, directory: Path):
        directory = FieldPath(directory)
        self.metadata = json.loads((directory / 'field.json').read_bytes())
        self.spacing = self.metadata['sampleSpacing']
        self.cols = round(360 / self.spacing)
        self.rows = self.cols // 2
        if self.metadata['encoding'] != 'f32-le' or self.rows % TILE:
            raise ValueError('Unsupported native height grid')
        self.tiles = NativeTiles(directory / 'tiles.bin', self.cols // TILE)

    def sample(self, lon, lat, cubic=False):
        x = (lon + 180.0) / self.spacing - 0.5
        y = (90.0 - lat) / self.spacing - 0.5
        col = np.floor(x).astype(np.int32)
        row = np.floor(y).astype(np.int32)
        xf = (x - col).astype(np.float32)
        yf = (y - row).astype(np.float32)

        def read_patch(r_lo, r_hi, c_lo, c_hi):
            rs = np.clip(np.arange(r_lo, r_hi + 1, dtype=np.int32), 0, self.rows - 1)
            cs = np.arange(c_lo, c_hi + 1, dtype=np.int32) % self.cols
            return self.tiles[rs[:, None] // TILE, cs[None, :] // TILE, rs[:, None] % TILE, cs[None, :] % TILE].copy()

        c_min, c_max = int(col.min()), int(col.max())
        r_min, r_max = int(row.min()), int(row.max())
        # Fast L1-cached local patch path (normal non-antimeridian tile spans ~20x20 source cells)
        if cubic and (c_max - c_min) < 256 and (r_max - r_min) < 256:
            patch = read_patch(r_min - 1, r_max + 2, c_min - 1, c_max + 2)
            lr = row - (r_min - 1)
            lc = col - (c_min - 1)
            wx0 = -0.5 * xf * (1.0 - xf) ** 2
            wx1 = 1.0 - 2.5 * xf * xf + 1.5 * xf ** 3
            wx2 = 0.5 * xf + 2.0 * xf * xf - 1.5 * xf ** 3
            wx3 = -0.5 * xf * xf * (1.0 - xf)
            wy0 = -0.5 * yf * (1.0 - yf) ** 2
            wy1 = 1.0 - 2.5 * yf * yf + 1.5 * yf ** 3
            wy2 = 0.5 * yf + 2.0 * yf * yf - 1.5 * yf ** 3
            wy3 = -0.5 * yf * yf * (1.0 - yf)
            result = np.zeros(xf.shape, dtype=np.float32)
            for j, wy in enumerate((wy0, wy1, wy2, wy3), -1):
                rj = lr + j
                row_val = (
                    patch[rj, lc - 1] * wx0 +
                    patch[rj, lc] * wx1 +
                    patch[rj, lc + 1] * wx2 +
                    patch[rj, lc + 2] * wx3
                )
                result += row_val * wy
            return result

        def values(rows, cols):
            return self.tiles[rows // TILE, cols // TILE, rows % TILE, cols % TILE]

        if cubic:
            def weights(t):
                return (-.5 * t * (1 - t) ** 2, 1 - 2.5 * t * t + 1.5 * t ** 3,
                        .5 * t + 2 * t * t - 1.5 * t ** 3, -.5 * t * t * (1 - t))

            result = np.zeros(np.broadcast_shapes(x.shape, y.shape), dtype=np.float32)
            for j, wy in enumerate(weights(yf), -1):
                rows = np.clip(row + j, 0, self.rows - 1)
                for i, wx in enumerate(weights(xf), -1):
                    result += values(rows, (col + i) % self.cols) * (wx * wy)
            return result
        c0, c1 = col % self.cols, (col + 1) % self.cols
        r0, r1 = row.clip(0, self.rows - 1), (row + 1).clip(0, self.rows - 1)
        top = values(r0, c0) * (1 - xf) + values(r0, c1) * xf
        bottom = values(r1, c0) * (1 - xf) + values(r1, c1) * xf
        return (top * (1 - yf) + bottom * yf).astype(np.float32)


def geo_grid(east, north, lon, lat):
    return (lon + east / (METRES_PER_DEGREE * math.cos(math.radians(lat))),
            lat + north / METRES_PER_DEGREE)


class TerrainGrid:
    """Address local stereographic metric grids worldwide."""

    def __init__(self, settings, source: NativeHeight):
        self.charts = settings['charts']
        self.columns = settings['chartColumns']
        self.stride = settings['chartStride']
        self.radius = settings['chartRadius']
        self.earth = settings['earthRadius']
        self.tile_metres = settings['tileSide'] * settings['spacing']
        self.source = source
        _, south, _, north = source.metadata['coverage']
        self.lat_bounds = (south + 2 * source.spacing, north - 2 * source.spacing)

    def chart_at(self, col, row):
        if 0 <= col < self.columns and 0 <= row and row * self.columns + col < len(self.charts):
            return self.charts[row * self.columns + col]
        return None

    def tile_chart(self, x, y):
        chart = self.chart_at(math.floor(x / self.stride + .5), math.floor(y / self.stride + .5))
        if chart is None or max(abs(x - chart['tileX']), abs(y - chart['tileY'])) > self.radius:
            raise ValueError('Invalid 120 m terrain tile address')
        return chart

    def sample(self, chart, east, north, cubic=False):
        x = east - chart['tileX'] * self.tile_metres
        y = north - chart['tileY'] * self.tile_metres
        angle_squared = (x * x + y * y) / (4 * self.earth ** 2)
        cosine = (1 - angle_squared) / (1 + angle_squared)
        scale = 1 / (self.earth * (1 + angle_squared))
        sin_origin, cos_origin = math.sin(chart['lat']), math.cos(chart['lat'])
        lat = np.degrees(np.arcsin(np.clip(cosine * sin_origin + y * scale * cos_origin, -1, 1)))
        lon = np.degrees(chart['lon'] + np.arctan2(x * scale, cosine * cos_origin - y * scale * sin_origin))
        return self.source.sample(lon, lat.clip(*self.lat_bounds), cubic=cubic)


PATCH_SIZE = 96
CONTEXT_PAD_120 = 64  # 7.68 km context halo on each side -> 46.08 km x 46.08 km single-pass context


class FastTerrainTiles:
    """One-step CUDA Graph engine for 120 m tiles (256 × 256, 30.72 km square).

    CPU extracts a 96x96 native DEM patch (~36 KiB) per tile; GPU CUDA Graph performs
    stereographic inverse projection, bicubic resampling, 46.08 km macro-context AI UNet
    inference and residual filtering in a single captured replay.
    """

    def __init__(self, settings, checkpoint: Path, device: str = 'cuda'):
        import torch

        self.torch = torch
        self.side = settings['tileSide']       # 256 (120 m)
        self.side_120 = self.side              # 256 (120 m)
        self.spacing = settings['spacing']     # 120
        self.tile_metres = self.side * self.spacing  # 30720 m
        self.pad = CONTEXT_PAD_120
        self.source = NativeHeight(DATA / '高度场')
        self.grid = TerrainGrid(settings, self.source)

        if device == 'cuda' and not torch.cuda.is_available():
            raise RuntimeError('CUDA is unavailable for terrain super-resolution')
        self.device = torch.device(device if device != 'auto' else ('cuda' if torch.cuda.is_available() else 'cpu'))
        if not checkpoint.is_file():
            raise FileNotFoundError(f'Missing feedforward terrain SR checkpoint: {checkpoint}')

        if self.device.type == 'cuda':
            torch.backends.cudnn.benchmark = False
            torch.backends.cuda.matmul.allow_tf32 = True
            torch.backends.cudnn.allow_tf32 = True

        ckpt = torch.load(checkpoint, map_location='cpu', weights_only=True)
        sr_net = CleanFastTerrainSR(in_ch=ckpt.get('in_ch', 10), base=ckpt.get('base', 32))
        sr_net.load_state_dict(ckpt['state_dict'])
        feat_net = GPUFeatureExtractor()
        self.dtype = torch.float16 if self.device.type == 'cuda' else torch.float32
        sr_net = sr_net.eval().to(device=self.device, dtype=self.dtype)
        feat_net = feat_net.eval().to(device=self.device)
        if self.device.type == 'cuda':
            sr_net = sr_net.to(memory_format=torch.channels_last)

        self.pipeline = FusedGPU60mPipeline(
            feat_net=feat_net,
            sr_net=sr_net,
            earth_radius=self.grid.earth,
            source_spacing=self.source.spacing,
            lat_min=self.grid.lat_bounds[0],
            lat_max=self.grid.lat_bounds[1],
            tile_side_120=self.side,
            context_pad_120=self.pad,
            patch_size=PATCH_SIZE,
        ).eval().to(device=self.device)

        self.graphs = {}
        if self.device.type == 'cuda':
            self._capture_graphs()

    def _capture_graphs(self):
        torch = self.torch
        with torch.inference_mode():
            for b in GRAPH_BUCKETS:
                host_patch = torch.zeros(b, 1, PATCH_SIZE, PATCH_SIZE, dtype=torch.float32).pin_memory()
                host_params = torch.zeros(b, 8, dtype=torch.float32).pin_memory()
                host_origin = torch.zeros(b, 2, dtype=torch.int64).pin_memory()
                host_out = torch.empty(b, self.side, self.side, 2, dtype=torch.float32).pin_memory()

                static_patch = torch.zeros(b, 1, PATCH_SIZE, PATCH_SIZE, device=self.device, dtype=torch.float32)
                static_params = torch.zeros(b, 8, device=self.device, dtype=torch.float32)
                static_origin = torch.zeros(b, 2, device=self.device, dtype=torch.int64)
                static_params[:, 7] = 1.0  # cos_origin = 1

                for _ in range(2):
                    _ = self.pipeline(static_patch, static_params, static_origin)
                torch.cuda.synchronize()
                graph = torch.cuda.CUDAGraph()
                with torch.cuda.graph(graph):
                    static_out = self.pipeline(static_patch, static_params, static_origin)
                graph.replay()
                torch.cuda.synchronize()
                self.graphs[b] = (
                    graph,
                    host_patch, host_params, host_origin, host_out,
                    static_patch, static_params, static_origin, static_out,
                )

    def _prepare_patch(self, x: int, y: int):
        """Extract a tiny 64x64 native DEM patch covering the tile + 16-cell 120 m halo (< 0.05 ms)."""
        chart = self.grid.tile_chart(x, y)
        tm = self.tile_metres
        margin = self.pad * FINE_PIXEL_M  # 1920 m halo
        dx_m = (x - chart['tileX']) * tm
        dy_m = (y + 1 - chart['tileY']) * tm
        # Sample 9 boundary/center points to bound native DEM indices
        ex = np.array([-margin, tm * 0.5, tm + margin], dtype=np.float64) + dx_m
        ny = np.array([margin, -tm * 0.5, -(tm + margin)], dtype=np.float64) + dy_m
        xx, yy = np.meshgrid(ex, ny)
        r2 = (xx * xx + yy * yy) / (4.0 * self.grid.earth ** 2)
        cos_a = (1.0 - r2) / (1.0 + r2)
        sc = 1.0 / (self.grid.earth * (1.0 + r2))
        sin_o, cos_o = math.sin(chart['lat']), math.cos(chart['lat'])
        lat = np.degrees(np.arcsin(np.clip(cos_a * sin_o + yy * sc * cos_o, -1.0, 1.0)))
        lon = np.degrees(chart['lon'] + np.arctan2(xx * sc, cos_a * cos_o - yy * sc * sin_o))
        lat = np.clip(lat, *self.grid.lat_bounds)

        sx = (lon + 180.0) / self.source.spacing - 0.5
        sy = (90.0 - lat) / self.source.spacing - 0.5
        c_min, c_max = int(math.floor(sx.min())) - 2, int(math.ceil(sx.max())) + 2
        r_min, r_max = int(math.floor(sy.min())) - 2, int(math.ceil(sy.max())) + 2

        # Ensure patch fits comfortably inside 64x64 and does not wrap antimeridian
        if (c_max - c_min + 1) > PATCH_SIZE or (r_max - r_min + 1) > PATCH_SIZE:
            return None

        rs = np.clip(np.arange(r_min, r_min + PATCH_SIZE, dtype=np.int32), 0, self.source.rows - 1)
        cs = np.arange(c_min, c_min + PATCH_SIZE, dtype=np.int32) % self.source.cols
        patch = self.source.tiles[
            rs[:, None] // TILE, cs[None, :] // TILE, rs[:, None] % TILE, cs[None, :] % TILE
        ].copy()
        if not np.isfinite(patch).all():
            raise ValueError('Native DEM is missing around the requested terrain tile')

        is_flat = bool(np.ptp(patch) < 1.0 or patch.max() <= 10.0)
        params = np.array([
            chart['lon'], chart['lat'], dx_m, dy_m,
            float(r_min), float(c_min), sin_o, cos_o,
        ], dtype=np.float32)
        origin_120 = (x * self.side_120 - self.pad, -(y + 1) * self.side_120 - self.pad)
        return patch, params, origin_120, is_flat

    def _fallback_tile(self, x: int, y: int) -> np.ndarray:
        """Safe CPU baseline fallback for extreme polar/antimeridian edge tiles."""
        size = self.side
        ix = x * size
        iy = -(y + 1) * size
        east = (np.arange(size)[None, :] + ix + 0.5) * self.spacing
        north = -(np.arange(size)[:, None] + iy + 0.5) * self.spacing
        base = self.grid.sample(self.grid.tile_chart(x, y), east, north, cubic=True)
        return np.stack((base, np.zeros_like(base)), axis=-1).astype('<f4', copy=False)

    def infer_batch(self, coordinates: list[list[int]]) -> np.ndarray:
        """Return contiguous (N, 256, 256, 2) <f4 elevation and residual at 120 m spacing."""
        n = len(coordinates)
        out = np.empty((n, self.side, self.side, 2), dtype='<f4')
        gpu_slots = []

        for idx, (x, y) in enumerate(coordinates):
            prep = self._prepare_patch(x, y)
            if prep is None:
                out[idx] = self._fallback_tile(x, y)
                continue
            patch, params, origin_120, is_flat = prep
            gpu_slots.append((idx, patch, params, origin_120, is_flat))

        m = len(gpu_slots)
        if m == 0:
            return out

        torch = self.torch
        if self.device.type == 'cuda':
            bucket = next((b for b in GRAPH_BUCKETS if b >= m), GRAPH_BUCKETS[-1])
            (graph, host_patch, host_params, host_origin, host_out,
             static_patch, static_params, static_origin, static_out) = self.graphs[bucket]
            p_np = host_patch.numpy()
            pr_np = host_params.numpy()
            or_np = host_origin.numpy()
            for slot, (_, patch, params, origin_120, _) in enumerate(gpu_slots):
                p_np[slot, 0] = patch
                pr_np[slot] = params
                or_np[slot, 0] = origin_120[0]
                or_np[slot, 1] = origin_120[1]
            with torch.inference_mode():
                static_patch.copy_(host_patch, non_blocking=True)
                static_params.copy_(host_params, non_blocking=True)
                static_origin.copy_(host_origin, non_blocking=True)
                graph.replay()
                host_out.copy_(static_out, non_blocking=True)
                torch.cuda.synchronize()
            res_np = host_out.numpy()
            for slot, (idx, _, _, _, is_flat) in enumerate(gpu_slots):
                tile = res_np[slot]
                if not np.isfinite(tile).all():
                    raise ValueError('120 m terrain model returned invalid elevation')
                if is_flat:
                    tile = tile.copy()
                    tile[..., 0] -= tile[..., 1]
                    tile[..., 1] = 0.0
                out[idx] = tile
        else:
            patches = torch.from_numpy(np.stack([s[1] for s in gpu_slots])[:, None]).to(self.device)
            params_t = torch.from_numpy(np.stack([s[2] for s in gpu_slots])).to(self.device)
            origins_t = torch.tensor([s[3] for s in gpu_slots], device=self.device, dtype=torch.int64)
            with torch.inference_mode():
                res = self.pipeline(patches, params_t, origins_t).cpu().numpy()
            for slot, (idx, _, _, _, _) in enumerate(gpu_slots):
                out[idx] = res[slot]

        return out


def _write_frame(stream, header: dict, payload: bytes = b''):
    head_bytes = json.dumps(header, separators=(',', ':')).encode('utf-8')
    stream.write(struct.pack('<I', len(head_bytes)))
    stream.write(head_bytes)
    if payload:
        stream.write(payload)
    stream.flush()


def serve_westward(args):
    raw_out = sys.stdout.buffer
    with redirect_stdout(sys.stderr):
        config = json.loads(sys.stdin.readline())
        worker = FastTerrainTiles(config, args.checkpoint, args.device)
    _write_frame(raw_out, {
        'ready': True,
        'device': worker.device.type,
        'model': 'feedforward-sr-v1',
        'version': MODEL_VERSION,
        'protocol': 'binary-v1',
    })
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            coordinates = json.loads(line)
            if not isinstance(coordinates, list) or not 1 <= len(coordinates) <= min(config['maxBatch'], 8) or any(
                not isinstance(tile, list) or len(tile) != 2 or any(type(n) is not int for n in tile)
                for tile in coordinates
            ):
                raise ValueError('Invalid 120 m terrain batch')
            start = time.perf_counter()
            with redirect_stdout(sys.stderr):
                tiles = worker.infer_batch(coordinates)
            payload = tiles.tobytes()
            elapsed = round(time.perf_counter() - start, 4)
            _write_frame(raw_out, {
                'tiles': coordinates,
                'seconds': elapsed,
                'device': worker.device.type,
                'bytes': len(payload),
            }, payload)
        except Exception as error:
            _write_frame(raw_out, {'error': str(error)})


def write_preview(directory: Path, baseline: np.ndarray, detail: np.ndarray):
    from PIL import Image, ImageDraw

    def relief(height):
        y, x = np.gradient(height, FINE_PIXEL_M)
        magnitude = np.sqrt(1 + 6.25 * (x * x + y * y))
        light = (0.72 + 1.25 * (-x + y)) / magnitude
        gray = np.clip(137 + light * 115, 45, 238)
        return Image.fromarray(np.stack([gray, gray * 0.94, gray * 0.80], axis=2).astype(np.uint8))

    size = baseline.shape[0]
    scale = max(1, 384 // size)
    width = size * scale
    sheet = Image.new('RGB', (2 * width + 2, width + 26), (39, 44, 45))
    draw = ImageDraw.Draw(sheet)
    for column, (name, height) in enumerate((('Native DEM', baseline), ('Native DEM + 1-Step SR', baseline + detail))):
        x = column * (width + 2)
        sheet.paste(relief(height).resize((width, width), Image.Resampling.BICUBIC), (x, 26))
        draw.text((x + 8, 7), name, fill=(244, 237, 216))
    sheet.save(directory / 'comparison.png')


def generate(args):
    import torch

    if not (-175 <= args.lon <= 175 and -80 <= args.lat <= 80 and 32 <= args.size <= 512):
        raise ValueError('Use a local window of 32-512 output cells within the supported latitudes and longitudes.')
    source = NativeHeight(DATA / '高度场')
    pad = TILE_PAD
    full_size = args.size + 2 * pad
    pixels = (np.arange(full_size) + 0.5 - full_size / 2) * FINE_PIXEL_M
    local_grid = np.meshgrid(pixels, -pixels)
    baseline_pad = source.sample(*geo_grid(*local_grid, args.lon, args.lat), cubic=True)
    if not np.isfinite(baseline_pad).all():
        raise ValueError('The geographic window requires valid native DEM samples.')

    device = torch.device(args.device if args.device != 'auto' else ('cuda' if torch.cuda.is_available() else 'cpu'))
    ckpt = torch.load(args.checkpoint, map_location='cpu', weights_only=True)
    sr_net = CleanFastTerrainSR(in_ch=ckpt.get('in_ch', 10), base=ckpt.get('base', 32))
    sr_net.load_state_dict(ckpt['state_dict'])
    dtype = torch.float16 if device.type == 'cuda' else torch.float32
    engine = FusedTerrainSR(GPUFeatureExtractor(), sr_net, pad=pad).eval().to(device=device, dtype=dtype)

    started = time.perf_counter()
    with torch.inference_mode():
        b_t = torch.from_numpy(baseline_pad[None, None]).to(device=device, dtype=dtype)
        xy_t = torch.tensor([[0, 0]], device=device, dtype=torch.int64)
        out = engine(b_t, xy_t)[0].cpu().numpy()
    baseline = baseline_pad[pad:pad + args.size, pad:pad + args.size]
    detail = out[..., 1].astype('<f4')
    edge = args.size * FINE_PIXEL_M / 2
    west, south = geo_grid(-edge, -edge, args.lon, args.lat)
    east, north = geo_grid(edge, edge, args.lon, args.lat)
    args.output.mkdir(parents=True, exist_ok=True)
    payload = detail.tobytes()
    with pack_writer(args.output / 'detail.bin') as stream:
        stream.write(payload)
    with pack_writer(args.output / 'preview.json') as stream:
        stream.write((json.dumps({
            'version': MODEL_VERSION, 'kind': 'feedforward-display-relief', 'layout': 'row-major-f32-le',
            'sha256': hashlib.sha256(payload).hexdigest(),
            'sampleSpacingMetres': FINE_PIXEL_M, 'size': args.size, 'bounds': [west, south, east, north],
            'edgeFadeCells': 6,
            'nativeSource': source.metadata['sources'][0]['product'],
            'model': 'CleanFastTerrainSR', 'device': device.type,
            'seconds': round(time.perf_counter() - started, 4),
            'detailRmsMetres': float(np.sqrt(np.mean(detail ** 2))),
            'detailMaxMetres': float(np.max(np.abs(detail))),
        }, indent=2) + '\n').encode('utf-8'))
    write_preview(args.output, baseline, detail)
    print((args.output / 'preview.json').read_text(encoding='utf-8'), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--checkpoint', type=Path, default=DEFAULT_CHECKPOINT)
    modes = parser.add_subparsers(dest='command', required=True)
    modes.add_parser('install-cuda', help='Install the pinned Windows CUDA runtime for the worker')
    preview = modes.add_parser('preview', help='Infer a local 120 m window with the 1-step feedforward model')
    preview.add_argument('--lon', type=float, default=-80.55)
    preview.add_argument('--lat', type=float, default=37.25)
    preview.add_argument('--size', type=int, default=128)
    preview.add_argument('--device', choices=('auto', 'cuda', 'cpu'), default='auto')
    preview.add_argument('--output', type=Path, default=PREVIEW_ROOT / 'feedforward-preview')
    worker = modes.add_parser('westward-worker', help='Serve worldwide 120 m terrain tiles on demand via CUDA Graph')
    worker.add_argument('--device', choices=('cuda', 'cpu', 'auto'), default='cuda')
    args = parser.parse_args()
    if args.command == 'install-cuda':
        install_windows_cuda(PREVIEW_ROOT)
    elif args.command == 'westward-worker':
        serve_westward(args)
    else:
        generate(args)


if __name__ == '__main__':
    with cache.tool_environment():
        main()
