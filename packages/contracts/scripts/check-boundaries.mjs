import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { ESLint } from "eslint";

const sourceExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs"]);
const importPattern = /(?:\bfrom\s*|\bimport\s*\()\s*["']([^"']+)["']/g;

function violations(file, source) {
  const normalized = file.replaceAll("\\", "/");
  const clientSource = normalized.startsWith("packages/api-client/src/");
  const uiSource =
    /^apps\/(?:customer-mobile|partner-mobile|marketing-web|admin-web)\//.test(
      normalized,
    );
  const errors = [];
  for (const match of source.matchAll(importPattern)) {
    const specifier = match[1];
    if (
      clientSource &&
      (/^@ordelan\/(?:api|database)(?:\/|$)/.test(specifier) ||
        /(?:^|\/)apps\/api\/src\//.test(specifier) ||
        /(?:^|\/)packages\/database\//.test(specifier))
    ) {
      errors.push(
        `${normalized}: generated client imports private server/database module ${specifier}`,
      );
    }
    if (
      uiSource &&
      (/^@ordelan\/database(?:\/|$)/.test(specifier) ||
        /^@ordelan\/api(?:\/|$)/.test(specifier) ||
        /(?:^|\/)apps\/api\/src\//.test(specifier) ||
        /(?:^|\/)packages\/database\/src\//.test(specifier))
    ) {
      errors.push(
        `${normalized}: app imports private server/database module ${specifier}`,
      );
    }
  }
  return errors;
}

async function walk(path) {
  const result = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) result.push(...(await walk(child)));
    else if (
      sourceExtensions.has(entry.name.slice(entry.name.lastIndexOf(".")))
    )
      result.push(child);
  }
  return result;
}

// Exercise the exact policy with a prohibited UI import and an allowed SDK import.
assert.equal(
  violations(
    "apps/customer-mobile/app/example.tsx",
    'import { db } from "@ordelan/database";',
  ).length,
  1,
);
assert.equal(
  violations(
    "apps/customer-mobile/app/example.tsx",
    'import type { paths } from "@ordelan/api-client";',
  ).length,
  0,
);
assert.equal(
  violations(
    "packages/api-client/src/example.ts",
    'import type { paths } from "./schema.js";',
  ).length,
  0,
);
assert.equal(
  violations(
    "packages/api-client/src/example.ts",
    'import { pool } from "../../apps/api/src/private.js";',
  ).length,
  1,
);

const paths = ["apps", "packages/api-client/src"];
const files = [];
for (const path of paths) {
  try {
    files.push(...(await walk(path)));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
const errors = [];
for (const file of files)
  errors.push(
    ...violations(relative(process.cwd(), file), await readFile(file, "utf8")),
  );
if (errors.length) throw new Error(errors.join("\n"));
const repositoryRoot = resolve(import.meta.dirname, "../../..");
const eslint = new ESLint({ cwd: repositoryRoot });
const fixturePath = join(
  repositoryRoot,
  "apps/customer-mobile/app/__boundary_fixture__.tsx",
);
const prohibited = await eslint.lintText(
  'import { db } from "@ordelan/database"; void db;',
  { filePath: fixturePath },
);
assert.ok(
  prohibited[0].messages.some(
    ({ ruleId }) => ruleId === "no-restricted-imports",
  ),
);
const allowed = await eslint.lintText(
  'import type { paths } from "@ordelan/api-client"; export type ClientPaths = paths;',
  { filePath: fixturePath },
);
assert.deepEqual(allowed[0].messages, []);

process.stdout.write(
  `Boundary checks passed for ${files.length} source files, a rejected UI database import, and an allowed generated-client import.\n`,
);
