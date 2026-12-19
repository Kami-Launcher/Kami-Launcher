import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const require = createRequire(import.meta.url);
const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const dist = local("./dist/");

/** The demo is a separate URL but uses the same built SPA entry and bundle. */
const demoRoutePlugin: Plugin = {
  name: "kami-demo-route",
  apply: "build",
  async closeBundle() {
    await mkdir(dist + "demo", { recursive: true });
    await copyFile(dist + "index.html", dist + "demo/index.html");
  },
};

const sharedPackages = new Map<string, string>([
  ["react", require.resolve("react")],
  ["react/jsx-runtime", require.resolve("react/jsx-runtime")],
  ["react/jsx-dev-runtime", require.resolve("react/jsx-dev-runtime")],
  ["framer-motion", require.resolve("framer-motion")],
  ["lucide-react", require.resolve("lucide-react")],
]);

/** Use one React instance for both the website entry and the launcher's real source tree. */
const sharedPackagesPlugin: Plugin = {
  name: "kami-website-shared-packages",
  enforce: "pre",
  resolveId(source) {
    return sharedPackages.get(source) ?? null;
  },
};

export default defineConfig({
  base: process.env.VERCEL === "1" ? "/" : "/Kami-Launcher/",
  plugins: [demoRoutePlugin, sharedPackagesPlugin, react()],
  resolve: {
    alias: [
      { find: "@tauri-apps/api/core", replacement: local("./src/web/tauri-core.ts") },
      { find: "@tauri-apps/api/event", replacement: local("./src/web/tauri-event.ts") },
      { find: "@tauri-apps/api/window", replacement: local("./src/web/tauri-window.ts") },
      { find: "@tauri-apps/api/webviewWindow", replacement: local("./src/web/tauri-webview-window.ts") },
      { find: "@tauri-apps/api/dpi", replacement: local("./src/web/tauri-dpi.ts") },
      { find: "@tauri-apps/plugin-dialog", replacement: local("./src/web/tauri-dialog.ts") },
      { find: "@tauri-apps/plugin-opener", replacement: local("./src/web/tauri-opener.ts") },
    ],
    dedupe: ["react", "react-dom"],
  },
  server: {
    port: 5175,
    strictPort: false,
  },
});
