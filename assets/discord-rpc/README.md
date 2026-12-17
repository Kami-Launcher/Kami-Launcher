# Discord RPC artwork

The four PNG assets used by Kami's built-in Discord Rich Presence are generated from
the same vector paths as the in-app logo, through `src/lib/shortcutIcon.ts`.

| File | Expected artwork | Size |
| --- | --- | --- |
| `launcher-dark.png` | Black background, white cat, black eyes. | 512×512 |
| `launcher-light.png` | White background, black cat, white eyes. | 512×512 |
| `small-dark.png` | Transparent PNG, white cat, black eyes. | 256×256 |
| `small-light.png` | Transparent PNG, black cat, white eyes. | 256×256 |

The Appearance panel also draws and previews these variants locally and lets users
export each PNG again. The checked-in files are the public images referenced by the
RPC payload; they are generated from the same shapes and colours, not separate artwork.

The transparent variants use real PNG alpha, not a checkerboard baked into the image.
