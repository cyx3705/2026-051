"""Install the pinned Windows CUDA runtime for terrain super-resolution."""

import hashlib
import json
import platform
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import Request, urlopen

def download_weight(url, target, size, workers=8):
    chunk_size = 16 * 1024 * 1024
    ranges = [(offset, min(size, offset + chunk_size)) for offset in range(0, size, chunk_size)]
    with target.open('wb') as stream:
        stream.truncate(size)

    def write_range(bounds):
        start, end = bounds
        for attempt in range(4):
            request = Request(url, headers={'Range': f'bytes={start}-{end - 1}'})
            try:
                with urlopen(request, timeout=42) as response, target.open('r+b') as stream:
                    if response.headers.get('Content-Range') != f'bytes {start}-{end - 1}/{size}':
                        raise ValueError('Unexpected response to a model weight range request')
                    stream.seek(start)
                    remaining = end - start
                    while remaining and (chunk := response.read(min(remaining, 1024 * 1024))):
                        stream.write(chunk)
                        remaining -= len(chunk)
                    if remaining:
                        raise OSError('Truncated model weight range')
                    return
            except (OSError, ValueError):
                if attempt == 3:
                    raise

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for index, _ in enumerate(pool.map(write_range, ranges), 1):
            if index == len(ranges) or index % 8 == 0:
                print(f'  {index}/{len(ranges)} chunks', flush=True)


def download(url, target, spec, workers=8):
    def valid(path):
        size, expected = spec
        if not path.is_file() or path.stat().st_size != size:
            return False
        with path.open('rb') as stream:
            return hashlib.file_digest(stream, 'sha256').hexdigest() == expected

    if valid(target):
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(3):
        with NamedTemporaryFile(dir=target.parent, suffix='.tmp', delete=False) as stream:
            staging = Path(stream.name)
        try:
            print(f'Downloading {target.name} (attempt {attempt + 1})', flush=True)
            if spec[0] > 16 * 1024 * 1024:
                download_weight(url, staging, spec[0], workers)
            else:
                with urlopen(url, timeout=90) as response, staging.open('wb') as stream:
                    while chunk := response.read(1024 * 1024):
                        stream.write(chunk)
                        if stream.tell() > spec[0]:
                            raise ValueError(f'Download exceeds expected file size: {target.name}')
            if not valid(staging):
                raise ValueError(f'Published digest or size mismatch: {target.name}')
            staging.replace(target)
            return
        except (OSError, ValueError):
            if attempt == 2:
                raise
        finally:
            staging.unlink(missing_ok=True)


def install_windows_cuda(root):
    """Install the official CUDA wheels in a separate import directory for the worker."""
    if sys.platform != 'win32' or sys.version_info[:2] != (3, 14) or platform.machine().upper() != 'AMD64':
        raise SystemExit('This installer targets the local Windows x64 Python 3.14 environment.')
    wheels = [
        ('torch-2.11.0+cu128-cp314-cp314-win_amd64.whl', 2770971557,
         'd6c21797ff75271b4fbdd905e2d703be4ecea5ea5bbdde4d1c201e9c71bc411d'),
        ('torchvision-0.26.0+cu128-cp314-cp314-win_amd64.whl', 9678588,
         '6319e1ba49c6f62ac9902f73d0eab207b8a4dc6b4d3392fe9edd9903fff1be0a'),
    ]
    runtime = root / 'cuda-runtime'
    ready = runtime / 'nomos-cuda.json'
    if ready.is_file():
        return
    paths = []
    for name, size, sha256 in wheels:
        path = root / 'wheels' / name
        url = f'https://download-r2.pytorch.org/whl/cu128/{name.replace("+", "%2B")}'
        download(url, path, (size, sha256), workers=16)
        paths.append(str(path))
    subprocess.run([sys.executable, '-m', 'pip', 'install', '--no-index', '--no-deps', '--upgrade',
                    '--target', str(runtime), *paths], check=True)
    with NamedTemporaryFile(mode='w', encoding='utf-8', dir=runtime, suffix='.tmp', delete=False) as output:
        json.dump([{'file': file, 'bytes': size, 'sha256': sha256} for file, size, sha256 in wheels], output)
        staging = Path(output.name)
    staging.replace(ready)
