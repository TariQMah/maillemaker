import { defineConfig } from "vite";

import { inlayGenerator } from "./src/server/inlay-generation.ts";

export default defineConfig({
  plugins: [inlayGenerator()],
  server: { port: 5178, strictPort: true },
  base: process.env.PAGES_BASE ?? "/", // GitHub Pages serves the app under /<repo>/
  build: { target: "es2022" },
});
