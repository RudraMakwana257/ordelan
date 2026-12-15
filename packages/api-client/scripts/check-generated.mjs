import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const temporaryDirectory = await mkdtemp(join(tmpdir(), "ordelan-client-"));
try {
  const repositoryRoot = join(import.meta.dirname, "../../..");
  for (const [contract, target] of [
    ["openapi.json", "schema.d.ts"],
    ["openapi.staging-booking.json", "staging-booking.d.ts"],
  ]) {
    const output = join(temporaryDirectory, target);
    execFileSync(
      "pnpm",
      [
        "exec",
        "openapi-typescript",
        join(repositoryRoot, "packages/contracts", contract),
        "-o",
        output,
      ],
      { stdio: "inherit" },
    );
    const expected = await readFile(output);
    const actual = await readFile(
      join(repositoryRoot, "packages/api-client/src", target),
    );
    if (!actual.equals(expected))
      throw new Error(`${target} is out of date; run pnpm contracts:generate`);
  }
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
