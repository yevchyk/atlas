import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** A page with only the big battles, to show and try them anywhere. Not a part of the game's own build. */
export default defineConfig({
  root: "demo",
  base: "./",
  publicDir: false,
  plugins: [react()],
  build: {
    // Plain names: a new build replaces the files of the old one.
    rollupOptions: {
      output: { entryFileNames: "[name].js", chunkFileNames: "[name].js", assetFileNames: "assets/[name][extname]" },
    },
    outDir: "../dist-demo",
    emptyOutDir: true,
    // The page is shown where its files count as foreign: WebGL takes only pictures that are inside the code.
    assetsInlineLimit: (file) => file.includes("/textures/") || file.includes("/cards-large/"),
    chunkSizeWarningLimit: 2000,
  },
});
