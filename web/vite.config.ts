import { defineConfig } from "vite";

export default defineConfig({
  // GitHub Pages serves the site from /<repository>/, so every path is relative.
  base: "./",
  build: { target: "es2022", chunkSizeWarningLimit: 1200 },
});
