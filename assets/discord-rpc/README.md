# Discord RPC artwork

The four Discord Rich Presence images are based on the original Kami SVG paths.

| File | Artwork | Canvas |
| --- | --- | --- |
| `launcher-dark.png` | Black background, white cat, black eyes. | 1024×1024 |
| `launcher-light.png` | White background, black cat, white eyes. | 1024×1024 |
| `small-dark.png` | Transparent background, white cat, black eyes. | 1024×1024 |
| `small-light.png` | Transparent background, black cat, white eyes. | 1024×1024 |

The matching `.svg` files are the editable vector sources. The launcher variants include
a solid square background; the small variants retain transparency.

The repository workflow uses `scripts/generate_discord_rpc_assets.py` and CairoSVG to
regenerate the four PNG files whenever one of these SVG sources changes. Transparent
variants use real PNG alpha, not a checkerboard baked into the image.
