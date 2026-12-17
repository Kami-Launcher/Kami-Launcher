# Discord RPC artwork placeholders

Kami's built-in Discord Rich Presence reads four public PNG files from this directory.
The actual artwork has intentionally **not** been generated or committed yet; these
filenames are placeholders so the images can be uploaded later without changing code.

| File | Expected artwork |
| --- | --- |
| `launcher-dark.png` | Square image, black background, white cat, black eyes. |
| `launcher-light.png` | Square image, white background, black cat, white eyes. |
| `small-dark.png` | Transparent PNG, white cat, black eyes. |
| `small-light.png` | Transparent PNG, black cat, white eyes. |

Recommended exports: 1024×1024 PNG for launcher artwork and 512×512 PNG with a
genuinely transparent background for small artwork. Keep the cat centered with
enough padding so Discord's crop does not cut off ears or paws.

The application currently points to these raw GitHub URLs on
`feature/discord-rpc-egdata-optimizations`. Add the four files with the exact names
above to make the images appear in Discord.
