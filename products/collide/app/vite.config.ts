import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // T8a: packages/frag (repo root) imports react: resolve it from this app (one copy).
  resolve: { dedupe: ["react", "react-dom"] },
  build: {
    rollupOptions: {
      input: { main: resolve(__dirname, "index.html"), overlay: resolve(__dirname, "overlay.html") },
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    // T8a: also packages/frag and the Frag packs it bundles (repo root).
    fs: { allow: ["..", "../../../packages", "../../frag/packs"] },
  },
});
