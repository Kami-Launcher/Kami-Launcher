//! Desktop shortcut with a custom icon (Windows). The interface draws the icon as a PNG;
//! here it is wrapped in an .ico file and applied to the "Kami Launcher" desktop shortcut.

use tauri::{AppHandle, Manager};

/// Wraps a PNG in a single-image .ico container (PNG-in-ICO is supported since Windows Vista).
fn png_to_ico(png: &[u8]) -> Vec<u8> {
    let mut ico = Vec::with_capacity(22 + png.len());
    ico.extend_from_slice(&[0, 0, 1, 0, 1, 0]); // header: reserved, type = icon, 1 image
    ico.extend_from_slice(&[0, 0, 0, 0, 1, 0, 32, 0]); // 256x256, no palette, 1 plane, 32 bpp
    ico.extend_from_slice(&(png.len() as u32).to_le_bytes());
    ico.extend_from_slice(&22u32.to_le_bytes());
    ico.extend_from_slice(png);
    ico
}

#[cfg(target_os = "windows")]
#[tauri::command]
pub fn apply_desktop_shortcut(app: AppHandle, png: Vec<u8>) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    if png.len() < 8 || &png[1..4] != b"PNG" {
        return Err("Image d'icône invalide.".into());
    }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    // A new file name each time: Windows caches icons by path.
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let ico_path = dir.join(format!("shortcut-icon-{stamp}.ico"));
    std::fs::write(&ico_path, png_to_ico(&png)).map_err(|e| e.to_string())?;
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with("shortcut-icon-") && name.ends_with(".ico") && entry.path() != ico_path {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }

    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let script = r#"
$ErrorActionPreference = 'Stop'
$ws = New-Object -ComObject WScript.Shell
$desktops = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('CommonDesktopDirectory')) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
$exe = $env:KAMI_EXE
$ico = $env:KAMI_ICO
$leaf = [IO.Path]::GetFileName($exe)
$dir = [IO.Path]::GetDirectoryName($exe).TrimEnd('\') + '\'
$updated = 0
foreach ($desktop in $desktops) {
  Get-ChildItem -LiteralPath $desktop -Filter '*.lnk' -ErrorAction SilentlyContinue | ForEach-Object {
    $s = $ws.CreateShortcut($_.FullName)
    $target = [string]$s.TargetPath
    $isOurs = ([IO.Path]::GetFileName($target) -eq $leaf) -or $target.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) -or ($_.BaseName -like 'Kami Launcher*')
    if ($isOurs) {
      try { $s.IconLocation = "$ico,0"; $s.Save(); $updated++ } catch { }
    }
  }
}
if ($updated -eq 0 -and $env:KAMI_CREATE -eq '1') {
  $s = $ws.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Kami Launcher.lnk'))
  $s.TargetPath = $exe
  $s.WorkingDirectory = Split-Path $exe
  $s.IconLocation = "$ico,0"
  $s.Save()
  $updated = 1
}
if ($updated -eq 0) { exit 3 }
"#;
    let status = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script])
        .env("KAMI_EXE", &exe)
        .env("KAMI_ICO", &ico_path)
        // A development build must not create a shortcut to its temporary executable.
        .env("KAMI_CREATE", if cfg!(debug_assertions) { "0" } else { "1" })
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("Impossible de mettre à jour le raccourci : {e}"))?;
    if status.code() == Some(3) {
        return Err("Aucun raccourci Kami Launcher trouvé sur le bureau (version de développement : installe l'appli pour en créer un).".into());
    }
    if !status.success() {
        return Err("Impossible de mettre à jour le raccourci du bureau.".into());
    }
    // Ask Windows to refresh the icons it shows.
    let _ = Command::new("ie4uinit.exe").arg("-show").creation_flags(CREATE_NO_WINDOW).status();
    Ok(ico_path.to_string_lossy().to_string())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn apply_desktop_shortcut(_app: AppHandle, _png: Vec<u8>) -> Result<String, String> {
    Err("Disponible uniquement sur Windows.".into())
}

/// Deletes the desktop shortcut(s) that point to this application.
#[cfg(target_os = "windows")]
#[tauri::command]
pub fn remove_desktop_shortcut() -> Result<u32, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let script = r#"
$ErrorActionPreference = 'Stop'
$ws = New-Object -ComObject WScript.Shell
$desktops = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('CommonDesktopDirectory')) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
$leaf = [IO.Path]::GetFileName($env:KAMI_EXE)
$dir = [IO.Path]::GetDirectoryName($env:KAMI_EXE).TrimEnd('\') + '\'
$removed = 0
foreach ($desktop in $desktops) {
  Get-ChildItem -LiteralPath $desktop -Filter '*.lnk' -ErrorAction SilentlyContinue | ForEach-Object {
    $s = $ws.CreateShortcut($_.FullName)
    $target = [string]$s.TargetPath
    $isOurs = ([IO.Path]::GetFileName($target) -eq $leaf) -or $target.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) -or ($_.BaseName -like 'Kami Launcher*')
    if ($isOurs) { try { Remove-Item -LiteralPath $_.FullName -Force; $removed++ } catch { } }
  }
}
if ($removed -eq 0) { exit 3 }
"#;
    let status = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script])
        .env("KAMI_EXE", &exe)
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("Impossible de retirer le raccourci : {e}"))?;
    if status.code() == Some(3) {
        return Err("Aucun raccourci Kami Launcher trouvé sur le bureau.".into());
    }
    if !status.success() {
        return Err("Impossible de retirer le raccourci du bureau.".into());
    }
    let _ = Command::new("ie4uinit.exe").arg("-show").creation_flags(CREATE_NO_WINDOW).status();
    Ok(1)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn remove_desktop_shortcut() -> Result<u32, String> {
    Err("Disponible uniquement sur Windows.".into())
}
