# Epic Launcher debug (Windows)

This development branch adds opt-in diagnostics for Epic game discovery. It does not yet decode or import the binary `.egstore/*.manifest` files; it records enough metadata to validate their header format before implementing a parser.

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

## What is recorded

- Whether the legacy Epic data directory and `Manifests/*.item` files are found.
- Which legacy manifests parse and the number of games accepted.
- First-level folders under `%USERPROFILE%\Epic Games` containing `.egstore`.
- For each `.egstore\*.manifest`: file size, first DWORD, candidate payload offset, two bytes at that offset, and first JSON byte offset.
- Whether the legacy `LauncherInstalled.dat` fallback adds games.

The log includes local install paths and game identifiers. Review it before sharing publicly.

## Current limitation

The `.egstore` probe is diagnostic only. The candidate offset and compressed payload format must be validated against multiple real manifests before they are used to import games. No guessed AppID or guessed executable is used by this branch.
