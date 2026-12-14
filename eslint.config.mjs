import parser from "@typescript-eslint/parser";
import prettier from "eslint-config-prettier";
import globals from "globals";

const nodeOnly = [
  "fs",
  "node:fs",
  "fs/promises",
  "node:fs/promises",
  "path",
  "node:path",
  "sharp",
];

/** @type {import("eslint").Linter.Config[]} */
export default [
  {
    ignores: [
      "**/dist/",
      "**/dist-islands/",
      "**/node_modules/",
      ".data/",
      "server/target/",
    ],
  },
  prettier,
  {
    files: ["**/*.{js,mjs,ts,tsx}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      parser,
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.nodeBuiltin },
    },
    rules: { curly: ["error", "all"] },
  },
  {
    // The renderer core and site templates also run in the browser preview.
    files: [
      "packages/static/src/**/*.{ts,tsx}",
      "examples/*/templates/**/*.{ts,tsx}",
    ],
    ignores: ["packages/static/src/node.ts", "packages/static/src/cli.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: nodeOnly.map((name) => ({
            name,
            message: "Browser-safe code: use node.ts for Node-only APIs.",
          })),
        },
      ],
    },
  },
];
