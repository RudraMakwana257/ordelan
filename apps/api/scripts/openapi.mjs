import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import { createOpenApiDocument } from "../dist/openapi.js";

const output = resolve(
  import.meta.dirname,
  "../../../packages/contracts/openapi.json",
);
const check = process.argv.includes("--check");
const document = await createOpenApiDocument();
const paths = Object.keys(document.paths ?? {}).sort();
if (paths.join(",") !== "/health/live,/health/ready") {
  throw new Error(`Unexpected OpenAPI paths: ${paths.join(", ")}`);
}
const bytes = `${JSON.stringify(document, null, 2)}\n`;

if (check) {
  const current = await readFile(output, "utf8");
  if (current !== bytes) {
    throw new Error(
      "OpenAPI artifact is out of date; run pnpm contracts:generate",
    );
  }
} else {
  await writeFile(output, bytes);
}
