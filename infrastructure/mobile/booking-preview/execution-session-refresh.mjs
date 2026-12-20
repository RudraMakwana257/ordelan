// Private runner IPC only: no HTTP endpoint, no real session refresh.
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { publishPrivateFixture } from "./founder-offer-journal.mjs";

const phases = [
  ["partner-execution", "partner"],
  ["customer-confirmation", "customer"],
  ["customer-final-read", "customer"],
];

export function createExecutionSessionRefresher(root, issue) {
  let next = 0;
  let pending;
  let closed = false;
  const written = [];
  return {
    issueNext() {
      if (closed || pending || next === phases.length)
        throw new Error("Unexpected execution fixture renewal");
      const [phase, role] = phases[next];
      const path = join(root, phase + "-session.json");
      pending = (async () => {
        const session = await issue(role);
        await publishPrivateFixture(path, JSON.stringify(session));
        written.push(path);
        next++;
      })().finally(() => {
        pending = undefined;
      });
      return pending;
    },
    async dispose() {
      closed = true;
      await pending?.catch(() => {});
      await Promise.all(written.map((path) => unlink(path)));
    },
  };
}
