import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default [
  { ignores: ["**/dist/**", "**/.next/**", "**/.expo/**", "**/next-env.d.ts"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: [
      "apps/{customer-mobile,partner-mobile,marketing-web,admin-web}/**/*.{ts,tsx,js,jsx}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@ordelan/database",
                "@ordelan/database/*",
                "@ordelan/api",
                "@ordelan/api/*",
                "@ordelan/api/src/*",
                "**/apps/api/src/*",
                "**/packages/database/src/*",
              ],
              message:
                "UI apps use the generated API client, never server or database internals.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["packages/api-client/src/**/*.{ts,tsx,js,jsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@ordelan/api",
                "@ordelan/api/*",
                "@ordelan/database",
                "@ordelan/database/*",
                "**/apps/api/src/*",
                "**/packages/database/src/*",
              ],
              message:
                "The generated SDK must depend only on the OpenAPI artifact.",
            },
          ],
        },
      ],
    },
  },
];
