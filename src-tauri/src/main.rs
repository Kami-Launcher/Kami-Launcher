#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    if args.first().is_some_and(|argument| argument == "--fps-capture-helper") {
        let exit_code = args.get(1)
            .map(|config| steam_launcher_lib::run_fps_capture_helper(config))
            .unwrap_or(2);
        std::process::exit(exit_code);
    }

    steam_launcher_lib::run();
}
