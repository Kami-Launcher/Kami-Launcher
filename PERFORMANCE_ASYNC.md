# Async performance work

This branch reduces time spent on Tauri command/runtime threads and parallelizes independent discovery workloads.

## Changes

- Game-library discovery runs Steam, Epic, other launcher and plugin scans concurrently in a blocking worker, while retaining deterministic merge precedence.
- Tokio runtime features are enabled for async runtime, multi-thread scheduling, macros and timers (in addition to synchronization).
- Riot local API requests reuse one configured HTTP client instead of rebuilding client/TLS state on each poll.

## Validation

Run `cargo fmt --check`, `cargo check --manifest-path src-tauri/Cargo.toml`, Rust tests and `npm run build` on CI. Platform-specific launcher detection and process APIs still require Windows/macOS/Linux validation.

## Safety boundaries

OS-control mutations (process priority, registry, power plans and capture state) are not parallelized: these operations have ordering and shared-state requirements. More disk-size and process-enumeration work can be moved into bounded blocking tasks in follow-up changes.
