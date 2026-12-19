# Discord RPC artwork

The four Discord Rich Presence images are based on the original Kami SVG paths.

| File | Artwork | Canvas |
| --- | --- | --- |
| `launcher-dark.png` | Black background, white cat, black eyes. | 512×512 |
| `launcher-light.png` | White background, black cat, white eyes. | 512×512 |
| `small-dark.png` | Transparent background, white cat, black eyes. | 256×256 |
| `small-light.png` | Transparent background, black cat, white eyes. | 256×256 |

The small logo artwork is intentionally padded: the cat occupies about 55% of
the transparent canvas so Discord's compact badge does not make it look oversized.
The visible badge backing around the image can still be drawn by Discord itself.

The matching `.svg` files are the editable vector sources. The launcher variants include
a solid square background; the small variants retain transparency.

The repository workflow uses `scripts/generate_discord_rpc_assets.py` and CairoSVG to
regenerate the four PNG files whenever one of these SVG sources changes. Transparent
variants use real PNG alpha, not a checkerboard baked into the image.
