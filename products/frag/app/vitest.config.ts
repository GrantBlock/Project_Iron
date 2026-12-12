import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  define: { __FRAG_VERSION__: JSON.stringify("0.0.0-test") },
  // T8a: packages/frag (outside this folder) imports react and the testing library: resolve them from this app (one copy).
  resolve: { dedupe: ["react", "react-dom", "@testing-library/react"] },
  server: { fs: { allow: ["../../.."] } },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}", "../../../packages/scope/**/*.test.ts", "../../../packages/frag/**/*.test.{ts,tsx}"],
    css: false,
  },
});
