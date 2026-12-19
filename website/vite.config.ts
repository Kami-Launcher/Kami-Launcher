import { createRequire } from "node:module";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const require = createRequire(import.meta.url);

export default defineConfig({
  base: "/Kami-Launcher/",
  plugins: [react()],
  ssr: {
    // motion-utils/motion-dom are CommonJS-compatible packages; bundling them
    // avoids Node's external ESM loader mismatch during prerendering.
    noExternal: ["framer-motion", "motion-dom", "motion-utils"],
  },
  resolve: {
    // Shared app components live above website/; force every React import to
    // use the website installation so the browser bundle has one React copy.
    dedupe: ["react", "react-dom"],
    alias: [
      { find: "react/jsx-runtime", replacement: require.resolve("react/jsx-runtime") },
      { find: "react/jsx-dev-runtime", replacement: require.resolve("react/jsx-dev-runtime") },
      { find: "react", replacement: require.resolve("react") },
      { find: "framer-motion", replacement: require.resolve("framer-motion") },
      { find: "lucide-react", replacement: require.resolve("lucide-react") },
    ],
  },
  server: {
    port: 5175,
    strictPort: false,
  },
});
