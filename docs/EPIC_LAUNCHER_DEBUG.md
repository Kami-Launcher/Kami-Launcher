# Epic Launcher debug (Windows)

This development branch imports local Epic installations from both legacy launcher manifests and the newer `.egstore/*.manifest` files.

## Enable the log

Open **Windows PowerShell** (not CMD) and run:

```powershell
$env:KAMI_EPIC_DEBUG = "1"
```

Then start Kami Launcher from that same PowerShell session. The scanner appends diagnostics to:

```
$env:TEMP\kami-epic-scan-debug.log
```

To display the log:

```powershell
Get-Content (Join-Path $env:TEMP "kami-epic-scan-debug.log") -Tail 200
```

To disable diagnostics for future launches, run:

```powershell
Remove-Item Env:KAMI_EPIC_DEBUG
```

## What is scanned

- Legacy Epic `Manifests/*.item` JSON manifests.
- First-level game folders under `%USERPROFILE%\Epic Games` and their `.egstore\*.manifest` files.
- JSON manifests (including the `AppNameString` and `LaunchExeString` fields).
- Binary Epic manifests with the 41-byte header, zlib payload, and SHA-1 integrity check.
- The install directory and launch executable. A missing executable does not cause the installed game entry to be discarded; it is simply not exposed as a direct executable path.
- Legacy `LauncherInstalled.dat` fallback entries.

The binary parser reads only the metadata section required for library discovery. It does not parse the chunk/file tables or decrypt encrypted manifests. Encrypted or malformed files are skipped safely.

## Debug output

Useful lines include:

- `.egstore manifest parsed`: metadata was decoded.
- `.egstore import accepted N game(s)`: parsed manifests passed the existing installed-game filters.
- `.egstore games added N`: entries were merged into the Epic library after duplicate filtering.
- `Epic Launcher scan finished: N game(s)`: final native Epic count before Legendary results are merged.

The log includes local install paths and game identifiers. Review it before sharing publicly.
