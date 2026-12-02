#!/usr/bin/env python3
"""Batch-convert dist-plaza static PNG assets to WebP for fast domestic mobile loading."""
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

TARGET_DIRS = {
    'avatars': {'max_side': 144, 'quality': 82},
    'strategies': {'max_side': 160, 'quality': 82},
    'boss-routes': {'max_side': 1280, 'quality': 82},
    'battlefields': {'max_side': 1280, 'quality': 82},
    'aistudio': {'max_side': 1280, 'quality': 80},
}


def convert_one(args):
    src_path, max_side, quality = args
    dst_path = os.path.splitext(src_path)[0] + '.webp'
    orig_size = os.path.getsize(src_path)
    with Image.open(src_path) as im:
        if im.mode not in ('RGB', 'RGBA'):
            im = im.convert('RGBA' if 'A' in im.getbands() else 'RGB')
        w, h = im.size
        if max_side and max(w, h) > max_side:
            scale = max_side / float(max(w, h))
            im = im.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.LANCZOS)
        im.save(dst_path, 'WEBP', quality=quality, method=5)
    new_size = os.path.getsize(dst_path)
    os.remove(src_path)
    return orig_size, new_size


def main():
    assets_root = sys.argv[1] if len(sys.argv) > 1 else os.path.join('dist-plaza', 'assets')
    jobs = []
    for folder, cfg in TARGET_DIRS.items():
        d = os.path.join(assets_root, folder)
        if not os.path.isdir(d):
            continue
        for root, _, files in os.walk(d):
            for fn in files:
                if fn.lower().endswith('.png'):
                    jobs.append((os.path.join(root, fn), cfg['max_side'], cfg['quality']))

    if not jobs:
        print('[plaza-webp] no PNG assets to convert')
        return

    with ThreadPoolExecutor(max_workers=min(8, os.cpu_count() or 4)) as ex:
        results = list(ex.map(convert_one, jobs))

    orig_total = sum(r[0] for r in results)
    new_total = sum(r[1] for r in results)
    saved_pct = (1 - new_total / orig_total) * 100 if orig_total else 0
    print(
        f'[plaza-webp] converted {len(results)} PNG -> WebP: '
        f'{orig_total / 1024 / 1024:.2f} MB -> {new_total / 1024 / 1024:.2f} MB (-{saved_pct:.1f}%)'
    )


if __name__ == '__main__':
    main()
