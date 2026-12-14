import path from "node:path";
import { fileURLToPath } from "node:url";
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

const repositoryRoot = path.dirname(fileURLToPath(import.meta.url));
const uiRoots = [
  "apps/customer-mobile",
  "apps/partner-mobile",
  "apps/marketing-web",
  "apps/admin-web",
  "packages/ui-mobile",
];
const databasePath = "packages/database";
const apiPrivatePath = "apps/api";

function staticModuleSpecifier(node) {
  if (node?.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0]?.value.cooked ?? node.quasis[0]?.value.raw;
  }
  if (node?.type === "TSLiteralType")
    return staticModuleSpecifier(node.literal);
  return undefined;
}

function isWithinPath(target, root) {
  const rel = path.relative(root, target);
  return (
    rel === "" ||
    (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel))
  );
}

const privateImportPlugin = {
  rules: {
    "no-private-module-imports": {
      meta: {
        type: "problem",
        schema: [],
        messages: {
          private:
            "Import of private API or database implementation is not allowed here: {{specifier}}",
          dynamic:
            "Dynamic imports must use a static module specifier so boundaries can be checked.",
        },
      },
      create(context) {
        const filename = context.filename;
        const isUi = uiRoots.some((root) =>
          isWithinPath(filename, path.join(repositoryRoot, root)),
        );
        const isClient = isWithinPath(
          filename,
          path.join(repositoryRoot, "packages/api-client/src"),
        );
        if (!isUi && !isClient) return {};

        function checkSpecifier(node, dynamic = false) {
          const specifier = staticModuleSpecifier(node);
          if (specifier === undefined) {
            if (dynamic) context.report({ node, messageId: "dynamic" });
            return;
          }

          const packagePrivate =
            specifier === "@ordelan/database" ||
            specifier.startsWith("@ordelan/database/") ||
            specifier === "@ordelan/api" ||
            specifier.startsWith("@ordelan/api/");
          let pathPrivate = false;
          if (specifier.startsWith(".") || path.isAbsolute(specifier)) {
            const target = path.resolve(path.dirname(filename), specifier);
            pathPrivate =
              isWithinPath(target, path.join(repositoryRoot, databasePath)) ||
              ((isUi || isClient) &&
                isWithinPath(
                  target,
                  path.join(repositoryRoot, apiPrivatePath),
                ));
          } else {
            const normalized = specifier
              .replaceAll("\\", "/")
              .replace(/^\.\//, "");
            pathPrivate =
              normalized === databasePath ||
              normalized.startsWith(`${databasePath}/`) ||
              normalized === apiPrivatePath ||
              normalized.startsWith(`${apiPrivatePath}/`);
          }
          if (packagePrivate || pathPrivate) {
            context.report({ node, messageId: "private", data: { specifier } });
          }
        }

        return {
          ImportDeclaration(node) {
            checkSpecifier(node.source);
          },
          ExportNamedDeclaration(node) {
            if (node.source) checkSpecifier(node.source);
          },
          ExportAllDeclaration(node) {
            checkSpecifier(node.source);
          },
          ImportExpression(node) {
            checkSpecifier(node.source, true);
          },
          CallExpression(node) {
            if (
              node.callee.type === "Identifier" &&
              node.callee.name === "require"
            ) {
              checkSpecifier(node.arguments[0], true);
            }
          },
          TSImportType(node) {
            checkSpecifier(node.argument);
          },
          TSExternalModuleReference(node) {
            checkSpecifier(node.expression);
          },
        };
      },
    },
  },
};

const boundaryConfig = {
  plugins: { privateImports: privateImportPlugin },
  rules: { "privateImports/no-private-module-imports": "error" },
};

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/.next/**",
      "**/.expo/**",
      "**/.turbo/**",
      "**/.cache/**",
      "**/coverage/**",
      "**/next-env.d.ts",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: [
      "apps/{customer-mobile,partner-mobile,marketing-web,admin-web}/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}",
      "packages/ui-mobile/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}",
    ],
    ...boundaryConfig,
    rules: {
      ...boundaryConfig.rules,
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
    files: ["packages/api-client/src/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
    ...boundaryConfig,
    rules: {
      ...boundaryConfig.rules,
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            "@ordelan/api",
            "@ordelan/api/*",
            "@ordelan/database",
            "@ordelan/database/*",
          ],
        },
      ],
    },
  },
];
