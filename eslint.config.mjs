// Quality gate lint (V3.3 T31): Sonar's JS rules, cognitive complexity limit 15.
// Existing issues are held in eslint-suppressions.json; new issues fail `npm run lint`.
import sonarjs from "eslint-plugin-sonarjs";
import tseslint from "typescript-eslint";
import vueParser from "vue-eslint-parser";

const sonarRules = {
  ...sonarjs.configs.recommended.rules,
  "sonarjs/cognitive-complexity": ["error", 15],
  // `void promise()` (fire-and-forget) and `void ref.value` (reactive read) are house idioms.
  "sonarjs/void-use": "off",
};

export default [
  { ignores: ["dist/**", "node_modules/**", "src-tauri/**", "coverage/**"] },
  {
    files: ["**/*.ts", "**/*.mjs"],
    languageOptions: { parser: tseslint.parser, sourceType: "module" },
    plugins: { sonarjs },
    rules: sonarRules,
  },
  {
    files: ["**/*.vue"],
    languageOptions: {
      parser: vueParser,
      parserOptions: { parser: tseslint.parser, sourceType: "module", extraFileExtensions: [".vue"] },
    },
    plugins: { sonarjs },
    rules: sonarRules,
  },
  // Layer seam (V3.3 T39): UI code goes through stores (composables); only stores and the
  // platform folders (lib/db, lib/sync, lib/desktop) touch storage or Tauri.
  {
    files: ["src/components/**", "src/views/**", "src/app/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["**/lib/db/**"], message: "UI reads and writes through a store (src/composables)." },
            { group: ["@tauri-apps/*"], message: "Platform calls live in lib/db, lib/sync or lib/desktop." },
          ],
        },
      ],
    },
  },
];
