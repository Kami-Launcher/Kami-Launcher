use std::env;
use std::process::Command;

fn git_output(manifest_dir: &str, args: &[&str]) -> Option<String> {
    let output = Command::new("git")
        .arg("-C")
        .arg(manifest_dir)
        .args(args)
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }

    let value = String::from_utf8(output.stdout).ok()?.trim().to_string();
    (!value.is_empty()).then_some(value)
}

fn non_empty_env(name: &str) -> Option<String> {
    env::var(name)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn main() {
    tauri_build::build();

    println!("cargo:rerun-if-env-changed=KAMI_BUILD_KIND");
    println!("cargo:rerun-if-env-changed=KAMI_BUILD_TAG");
    println!("cargo:rerun-if-env-changed=KAMI_BUILD_COMMIT");

    let manifest_dir = env::var("CARGO_MANIFEST_DIR").unwrap_or_else(|_| ".".to_string());
    let build_kind = if non_empty_env("KAMI_BUILD_KIND").as_deref() == Some("release") {
        "release"
    } else {
        "dev"
    };

    // Release workflows provide the checked-out tag target explicitly. Local
    // builds fall back to the Git checkout available on the developer machine.
    let commit_full = non_empty_env("KAMI_BUILD_COMMIT")
        .or_else(|| git_output(&manifest_dir, &["rev-parse", "HEAD"]))
        .unwrap_or_else(|| "unknown".to_string());

    let commit_short = if commit_full != "unknown" {
        commit_full.chars().take(7).collect::<String>()
    } else {
        git_output(&manifest_dir, &["rev-parse", "--short=7", "HEAD"])
            .unwrap_or_else(|| "unknown".to_string())
    };

    let display_version = if build_kind == "release" {
        non_empty_env("KAMI_BUILD_TAG")
            .unwrap_or_else(|| format!("v{}", env!("CARGO_PKG_VERSION")))
    } else {
        "DEV".to_string()
    };

    println!("cargo:rustc-env=KAMI_BUILD_KIND={build_kind}");
    println!("cargo:rustc-env=KAMI_BUILD_VERSION={display_version}");
    println!("cargo:rustc-env=KAMI_BUILD_COMMIT_SHORT={commit_short}");
    println!("cargo:rustc-env=KAMI_BUILD_COMMIT={commit_full}");
}
