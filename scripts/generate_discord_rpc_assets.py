#!/usr/bin/env python3
"""Rasterize the four Kami Discord RPC SVG variants at their target sizes."""
from pathlib import Path
import cairosvg

ROOT = Path(__file__).resolve().parents[1]
ASSET_DIR = ROOT / "assets" / "discord-rpc"
SIZES = {
    "launcher-dark": 512,
    "launcher-light": 512,
    "small-dark": 256,
    "small-light": 256,
}

for name, size in SIZES.items():
    source = ASSET_DIR / f"{name}.svg"
    target = ASSET_DIR / f"{name}.png"
    cairosvg.svg2png(
        url=str(source),
        write_to=str(target),
        output_width=size,
        output_height=size,
        background_color=None,  # Keep the transparent variants fully alpha-backed.
    )
    print(f"Generated {target.relative_to(ROOT)} ({size}x{size})")
