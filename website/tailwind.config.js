/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
    "../src/components/LibraryGrid.tsx",
    "../src/components/ActivityHeatmap.tsx",
  ],
  theme: {
    extend: {
      fontFamily: { sans: ["Inter", "Segoe UI", "system-ui", "-apple-system", "sans-serif"] },
    },
  },
  plugins: [],
};
