import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createOneTimeSessionReader } from "./offer-session.ts";

test("a stalled Partner session fails closed across mounts", async (t) => {
  for (const stalledStage of ["read", "consume"]) {
    await t.test(stalledStage, async (t) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const pendingStorage = Promise.withResolvers();
      const entered = Promise.withResolvers();
      const calls = [];
      async function storageStep(stage, value) {
        calls.push(stage);
        if (stage === stalledStage) {
          entered.resolve();
          await pendingStorage.promise;
        }
        return value;
      }
      const read = createOneTimeSessionReader(
        () => storageStep("read", "synthetic session"),
        () => storageStep("consume"),
      );
      const first = read();
      assert.equal(read(), first);
      let failure;
      void first.catch((error) => {
        failure = error;
      });
      await entered.promise;
      t.mock.timers.tick(14_999);
      await setImmediate();
      assert.equal(failure, undefined);
      t.mock.timers.tick(1);
      await setImmediate();
      assert.match(failure?.message ?? "", /Partner session setup timed out/);

      pendingStorage.resolve();
      await setImmediate();
      assert.deepEqual(
        calls,
        stalledStage === "read" ? ["read"] : ["read", "consume"],
      );
      assert.equal(read(), first);
      await assert.rejects(read(), (error) => error === failure);
    });
  }
});
