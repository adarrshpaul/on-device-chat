import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  { ignores: ["dist", "docs", "node_modules", "tests", "scripts"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": ["warn", { "argsIgnorePattern": "^_", "varsIgnorePattern": "^_" }],
      "no-unused-vars": "off",
      "no-empty": ["error", { "allowEmptyCatch": true }]
    }
  },
  // Plain scripts of the demo pages: they run in a browser without a build.
  { files: ["public/**/*.js"], languageOptions: { globals: globals.browser } }
);
