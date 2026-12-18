#!/usr/bin/env python3
"""Rasterize the four Kami Discord RPC SVG variants into 1024px PNG assets."""
from pathlib import Path
import cairosvg

ROOT = Path(__file__).resolve().parents[1]
ASSET_DIR = ROOT / "assets" / "discord-rpc"
NAMES = ("launcher-dark", "launcher-light", "small-dark", "small-light")

for name in NAMES:
    source = ASSET_DIR / f"{name}.svg"
    target = ASSET_DIR / f"{name}.png"
    cairosvg.svg2png(
        url=str(source),
        write_to=str(target),
        output_width=1024,
        output_height=1024,
    )
    print(f"Generated {target.relative_to(ROOT)}")
