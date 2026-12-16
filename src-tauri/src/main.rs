// Test build: keep the Windows console subsystem enabled so diagnostic output
// remains visible when Kami Launcher is started from Explorer or a shortcut.
// Remove this override again for production GUI-only releases.

fn main() {
    #[cfg(target_os = "windows")]
    println!("[Kami Launcher] Console de diagnostic active.");

    steam_launcher_lib::run();
}
