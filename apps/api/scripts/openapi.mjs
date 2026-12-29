import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import { createOpenApiDocument } from "../dist/openapi.js";
import { createStagingOpenApiDocument } from "../dist/staging-openapi.js";

const [mode, ...extra] = process.argv.slice(2);
if (extra.length !== 0 || (mode !== undefined && mode !== "--check")) {
  throw new Error("Usage: node scripts/openapi.mjs [--check]");
}
const check = mode === "--check";

async function writeContract(file, document, expectedPaths) {
  const output = resolve(
    import.meta.dirname,
    "../../../packages/contracts",
    file,
  );
  const paths = Object.keys(document.paths ?? {}).sort();
  if (paths.join(",") !== expectedPaths)
    throw new Error(`Unexpected OpenAPI paths in ${file}: ${paths.join(", ")}`);
  const bytes = `${JSON.stringify(document, null, 2)}\n`;
  if (check) {
    if ((await readFile(output, "utf8")) !== bytes)
      throw new Error(`${file} is out of date; run pnpm contracts:generate`);
  } else {
    await writeFile(output, bytes);
  }
}

await writeContract(
  "openapi.json",
  await createOpenApiDocument(),
  "/health/live,/health/ready",
);
await writeContract(
  "openapi.staging-booking.json",
  await createStagingOpenApiDocument(),
  "/v1/admin/bookings/pending,/v1/admin/bookings/{bookingId}/offers,/v1/bookings,/v1/bookings/{bookingId}/arrive,/v1/bookings/{bookingId}/confirm-completion,/v1/bookings/{bookingId}/en-route,/v1/bookings/{bookingId}/start,/v1/bookings/{bookingId}/submit-completion,/v1/bookings/{id},/v1/offers/{offerId}/accept,/v1/partners/me/jobs,/v1/partners/me/offers,/v1/quotes",
);
