#!/usr/bin/env python3
"""Crop a chroma-selected subject out of a JPEG into a PNG using forge's stdlib decoder."""
from __future__ import annotations

import argparse
import json
import struct
import sys
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "forge" / "_shared"))
from jpeg import decode_jpeg  # noqa: E402

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def write_png(path: Path, width: int, height: int, pixels: list[tuple[int, int, int, int]]) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        header = struct.pack(">I", len(data)) + tag + data
        return header + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    for y in range(height):
        raw.append(0)
        row = y * width
        for x in range(width):
            r, g, b, a = pixels[row + x]
            raw.extend((r, g, b, a))
    path.write_bytes(
        PNG_SIGNATURE
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )


def chroma_mask(r: int, g: int, b: int, mode: str) -> bool:
    if mode == "yellow":
        return r > 170 and g > 140 and b < 110 and (r + g) > b * 3
    if mode == "purple":
        return r > 90 and b > 90 and g < 120 and r + b > g * 2.2 and r > g + 15
    if mode == "cyan":
        return g > 90 and b > 90 and r < 120 and g + b > r * 2.1
    raise ValueError(mode)


def crop(pixels, width: int, height: int, mode: str, pad: int) -> tuple[int, int, int, int] | None:
    xs: list[int] = []
    ys: list[int] = []
    for y in range(height):
        row = y * width
        for x in range(width):
            r, g, b, _a = pixels[row + x]
            if chroma_mask(r, g, b, mode):
                xs.append(x)
                ys.append(y)
    if len(xs) < 80:
        return None
    return (
        max(0, min(xs) - pad),
        max(0, min(ys) - pad),
        min(width, max(xs) + pad + 1),
        min(height, max(ys) + pad + 1),
    )


def extract(pixels, width: int, box: tuple[int, int, int, int], mode: str) -> list[tuple[int, int, int, int]]:
    x0, y0, x1, y1 = box
    out: list[tuple[int, int, int, int]] = []
    for y in range(y0, y1):
        row = y * width
        for x in range(x0, x1):
            r, g, b, a = pixels[row + x]
            if chroma_mask(r, g, b, mode):
                out.append((r, g, b, 255))
            else:
                out.append((16, 34, 38, 255))
    return out


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image", type=Path)
    parser.add_argument("--mode", choices=("yellow", "purple", "cyan"), required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--pad", type=int, default=18)
    args = parser.parse_args(argv)
    width, height, pixels = decode_jpeg(args.image.read_bytes())
    box = crop(pixels, width, height, args.mode, args.pad)
    if box is None:
        print(f"no {args.mode} subject found", file=sys.stderr)
        return 1
    x0, y0, x1, y1 = box
    cropped = extract(pixels, width, box, args.mode)
    write_png(args.out, x1 - x0, y1 - y0, cropped)
    print(json.dumps({"box": [x0, y0, x1, y1], "out": str(args.out), "size": [x1 - x0, y1 - y0]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
