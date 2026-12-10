import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import ironDesigner from "./eslint/no-app-imports.js";

export default tseslint.config(
  { ignores: ["node_modules", "dist", "coverage"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    // The package never imports from the standalone shell (RUN.md, "Standalone first").
    files: ["**/*.{js,mjs,cjs,ts,tsx,mts,cts}"],
    plugins: { "iron-designer": ironDesigner },
    rules: { "iron-designer/no-app-imports": "error" },
  },
  {
    files: ["eslint/**/*.js", "*.config.{js,ts}"],
    languageOptions: { globals: { process: "readonly", console: "readonly" } },
  },
);
