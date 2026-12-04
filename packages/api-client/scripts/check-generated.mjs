import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const temporaryDirectory = await mkdtemp(join(tmpdir(), "ordelan-client-"));
try {
  const output = join(temporaryDirectory, "schema.d.ts");
  const repositoryRoot = join(import.meta.dirname, "../../..");
  execFileSync(
    "pnpm",
    [
      "exec",
      "openapi-typescript",
      join(repositoryRoot, "packages/contracts/openapi.json"),
      "-o",
      output,
    ],
    { stdio: "inherit" },
  );
  const expected = await readFile(output);
  const actual = await readFile(
    join(repositoryRoot, "packages/api-client/src/schema.d.ts"),
  );
  if (!actual.equals(expected))
    throw new Error(
      "Generated API client is out of date; run pnpm contracts:generate",
    );
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
