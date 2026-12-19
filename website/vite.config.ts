import { createRequire } from "node:module";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const require = createRequire(import.meta.url);
const sharedPackages = new Map<string, string>([
  ["react", require.resolve("react")],
  ["react/jsx-runtime", require.resolve("react/jsx-runtime")],
  ["react/jsx-dev-runtime", require.resolve("react/jsx-dev-runtime")],
  ["framer-motion", require.resolve("framer-motion")],
  ["lucide-react", require.resolve("lucide-react")],
]);

/** Resolve shared source imports to the website's node_modules in the browser,
 * while keeping React external in SSR so react-dom/server and hooks share one copy. */
const sharedPackagesPlugin: Plugin = {
  name: "kami-website-shared-packages",
  enforce: "pre",
  resolveId(source, _importer, options) {
    if (options?.ssr && /^(react|react-dom)(\/|$)/.test(source)) {
      return { id: source, external: true };
    }
    return sharedPackages.get(source) ?? null;
  },
};

export default defineConfig({
  base: process.env.VERCEL === "1" ? "/" : "/Kami-Launcher/",
  plugins: [sharedPackagesPlugin, react()],
  ssr: {
    external: ["react", "react-dom"],
    // Framer Motion's runtime packages must be bundled: Node's external ESM
    // loader does not correctly interop their CommonJS entry points.
    noExternal: ["framer-motion", "motion-dom", "motion-utils", "@emotion/is-prop-valid", "@emotion/memoize"],
  },
  resolve: {
    dedupe: ["react", "react-dom"],
  },
  server: {
    port: 5175,
    strictPort: false,
  },
});
