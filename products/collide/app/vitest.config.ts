import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The shell shows the design system's logo file (../design-system/assets/logo), as vite.config.ts allows.
  // T8a: packages/frag (repo root) imports react and the testing library: resolve them from this app (one copy).
  resolve: { dedupe: ["react", "react-dom", "@testing-library/react"] },
  server: { fs: { allow: ["../../.."] } },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
  },
});
