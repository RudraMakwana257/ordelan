import assert from "node:assert/strict";
import test from "node:test";
import {
  recordStagingAdmission,
  releaseStagingAdmission,
} from "../dist/booking/staging-admission.js";

const bookingId = "10000000-0000-4000-8000-000000000001";
const guardId = "20000000-0000-4000-8000-000000000001";
const deadline = new Date("2030-01-02T09:00:00.000Z");

for (const [command, operation, args] of [
  ["INSERT", recordStagingAdmission, [bookingId, guardId, deadline]],
  ["DELETE", releaseStagingAdmission, [bookingId, guardId]],
]) {
  test(`staging admission requires a matching ${command} acknowledgement for one row`, async (t) => {
    await t.test("matching acknowledgement succeeds", async (subtest) => {
      const query = subtest.mock.fn(async (sql, params) => {
        assert.ok(sql.trimStart().startsWith(command + " "));
        assert.deepEqual(params, args);
        return { command, rowCount: 1 };
      });
      await operation({ query }, ...args);
      assert.equal(query.mock.callCount(), 1);
    });

    for (const result of [
      { command: "SELECT", rowCount: 1 },
      { rowCount: 1 },
      { command, rowCount: 0 },
      { command, rowCount: 2 },
      { command, rowCount: null },
    ]) {
      await t.test(JSON.stringify(result), async (subtest) => {
        const query = subtest.mock.fn(async () => result);
        await assert.rejects(operation({ query }, ...args), {
          code: "SERVICE_UNAVAILABLE",
        });
        assert.equal(query.mock.callCount(), 1);
      });
    }
  });
}
