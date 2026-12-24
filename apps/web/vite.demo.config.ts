import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * Pages to show and try one part of the game anywhere, without the server: the big battles, and with
 * `--mode town` the town in 3D. Not a part of the game's own build.
 */
export default defineConfig(({ mode }) => ({
  root: mode === "town" ? "demo-town" : "demo",
  base: "./",
  publicDir: false,
  plugins: [react()],
  build: {
    // Plain names: a new build replaces the files of the old one.
    rollupOptions: {
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "[name].js",
        assetFileNames: "assets/[name][extname]",
        // The town is small enough to be one file: easier to hand over.
        inlineDynamicImports: mode === "town",
      },
    },
    outDir: mode === "town" ? "../dist-demo-town" : "../dist-demo",
    emptyOutDir: true,
    // The page is shown where its files count as foreign: WebGL takes only pictures that are inside the code.
    // Signs and frames go inside too: a hundred small files are slower than one.
    assetsInlineLimit: (file, content) =>
      mode === "town" || file.includes("/textures/") || file.includes("/cards-large/") || content.length < 24_000,
    chunkSizeWarningLimit: 2000,
  },
}));
