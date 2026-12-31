import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

/** @type {import("eslint").Linter.RulesRecord} */
const noRawHtml = {
  "no-restricted-syntax": [
    "error",
    {
      selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
      message: "Source content is hostile. Render it as text.",
    },
    {
      selector: "MemberExpression[property.name=/^(innerHTML|outerHTML|insertAdjacentHTML)$/]",
      message: "Source content is hostile. Render it as text.",
    },
  ],
};

export default defineConfig(
  globalIgnores(["dist", ".wrangler", ".tmp", "test-results", "playwright-report", "src/worker/runtime.d.ts"]),
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: { allowDefaultProject: ["public/*.js"] } } },
    rules: {
      ...noRawHtml,
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  { files: ["src/client/**/*.{ts,tsx}"], extends: [reactHooks.configs.flat["recommended-latest"]] },
  // TypeScript already reports undefined names in checked JavaScript.
  { files: ["scripts/**", "e2e/**", "*.config.js"], rules: { "no-undef": "off" } },
  {
    files: ["public/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: { document: "readonly", localStorage: "readonly", matchMedia: "readonly" } },
  },
);
