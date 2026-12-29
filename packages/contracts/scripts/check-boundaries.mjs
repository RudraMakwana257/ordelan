import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { ESLint } from "eslint";

const repositoryRoot = path.resolve(import.meta.dirname, "../../..");
const sourceRoots = [
  "apps/customer-mobile",
  "apps/partner-mobile",
  "apps/marketing-web",
  "apps/admin-web",
  "packages/api-client/src",
  "packages/ui-mobile/src",
];
const skippedDirectories = new Set([
  "node_modules",
  "dist",
  "build",
  "cache",
  "coverage",
  ".next",
  ".expo",
  ".turbo",
  ".cache",
]);
const sourceExtensions = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
]);

async function sourceFiles(root) {
  const result = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name);
    if (entry.isDirectory()) {
      if (!skippedDirectories.has(entry.name)) {
        result.push(...(await sourceFiles(file)));
      }
    } else if (sourceExtensions.has(path.extname(entry.name))) {
      result.push(file);
    }
  }
  return result;
}

const eslint = new ESLint({ cwd: repositoryRoot });
const files = [];
for (const root of sourceRoots) {
  const absoluteRoot = path.join(repositoryRoot, root);
  try {
    files.push(...(await sourceFiles(absoluteRoot)));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function blockingDiagnostics(result) {
  return result.messages
    .filter(
      ({ fatal, ruleId }) =>
        fatal ||
        ruleId === "privateImports/no-private-module-imports" ||
        ruleId === "no-restricted-imports",
    )
    .map((message) => ({ ...message, filePath: result.filePath }));
}

const actualResults = await eslint.lintFiles(files);
const actualViolations = actualResults.flatMap(blockingDiagnostics);
if (actualViolations.length) {
  throw new Error(
    actualViolations
      .map(({ filePath, line, message }) => `${filePath}:${line}: ${message}`)
      .join("\n"),
  );
}

const fixtures = [
  {
    name: "source that cannot be parsed",
    file: "apps/customer-mobile/app/__boundary_fixture__.tsx",
    code: "export const incomplete = ;",
    denied: true,
  },
  {
    name: "static package import",
    file: "apps/customer-mobile/app/__boundary_fixture__.tsx",
    code: 'import { db } from "@ordelan/database"; void db;',
    denied: true,
  },
  {
    name: "side-effect import",
    file: "apps/partner-mobile/app/__boundary_fixture__.jsx",
    code: 'import "@ordelan/api";',
    denied: true,
  },
  {
    name: "dynamic import",
    file: "apps/marketing-web/app/__boundary_fixture__.mjs",
    code: 'void import("@ordelan/database");',
    denied: true,
  },
  {
    name: "constant-template dynamic import",
    file: "apps/admin-web/app/__boundary_fixture__.mts",
    code: "void import(`@ordelan/api`);",
    denied: true,
  },
  {
    name: "relative static API import",
    file: "apps/customer-mobile/app/__boundary_fixture__.tsx",
    code: 'import "../../api/src/private.js";',
    denied: true,
  },
  {
    name: "relative TypeScript import type",
    file: "apps/partner-mobile/app/__boundary_fixture__.tsx",
    code: 'import type { PrivateApi } from "../../api/src/private.js"; export type X = PrivateApi;',
    denied: true,
  },
  {
    name: "CommonJS require",
    file: "apps/admin-web/app/__boundary_fixture__.cjs",
    code: 'const db = require("@ordelan/database"); void db;',
    denied: true,
  },
  {
    name: "generated SDK private relative import",
    file: "packages/api-client/src/__boundary_fixture__.ts",
    code: 'import "../../../apps/api/src/private.js";',
    denied: true,
  },
  {
    name: "generated SDK dynamic API package import",
    file: "packages/api-client/src/__boundary_fixture__.mts",
    code: 'void import("@ordelan/api");',
    denied: true,
  },
  {
    name: "generated SDK relative API build import",
    file: "packages/api-client/src/__boundary_fixture__.tsx",
    code: 'import "../../../apps/api/dist/private.js";',
    denied: true,
  },
  {
    name: "relative TypeScript import-equals to API implementation",
    file: "apps/customer-mobile/app/__boundary_fixture__.cts",
    code: 'import PrivateApi = require("../../api/dist/private.js"); void PrivateApi;',
    denied: true,
  },
  {
    name: "allowed relative TypeScript import-equals",
    file: "apps/customer-mobile/app/__boundary_fixture__.cts",
    code: 'import Local = require("./local.js"); void Local;',
    denied: false,
  },
  {
    name: "non-static dynamic import",
    file: "apps/customer-mobile/app/__boundary_fixture__.tsx",
    code: "void import(moduleName);",
    denied: true,
  },
  {
    name: "allowed generated client type",
    file: "apps/customer-mobile/app/__boundary_fixture__.tsx",
    code: 'import type { paths } from "@ordelan/api-client"; export type ClientPaths = paths;',
    denied: false,
  },
  {
    name: "dependency names in comments and strings",
    file: "apps/customer-mobile/app/__boundary_fixture__.tsx",
    code: `// import "@ordelan/database";
void "import('@ordelan/api')"; export {};`,
    denied: false,
  },
];

for (const fixture of fixtures) {
  const [result] = await eslint.lintText(fixture.code, {
    filePath: path.join(repositoryRoot, fixture.file),
  });
  const violations = blockingDiagnostics(result);
  assert.equal(
    violations.length > 0,
    fixture.denied,
    `Unexpected boundary result for ${fixture.name}: ${result.messages.map(({ message }) => message).join("; ")}`,
  );
}

process.stdout.write(
  `Boundary checks passed for ${files.length} owned source files and ${fixtures.length} import fixtures.\n`,
);
