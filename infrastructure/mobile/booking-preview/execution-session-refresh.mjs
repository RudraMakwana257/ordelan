// Private runner IPC only: no HTTP endpoint, no real session refresh.
import { randomUUID } from "node:crypto";
import { linkSync } from "node:fs";
import { open, unlink } from "node:fs/promises";
import { join } from "node:path";

const phases = [
  ["partner-execution", "partner"],
  ["customer-confirmation", "customer"],
  ["customer-final-read", "customer"],
];

async function removeIfPresent(remove, path) {
  try {
    await remove(path);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
}

export function createExecutionSessionRefresher(
  root,
  issue,
  { removeTemporary = unlink, removeFinal = unlink } = {},
) {
  let next = 0;
  let issuing = false;
  let disposal;
  const written = [];
  const pending = new Set();
  const pendingTemporaryRemovals = [];
  async function removeSessions() {
    await Promise.allSettled([...pending]);
    const [published, temporary] = await Promise.all([
      Promise.allSettled(
        written.map((path) => removeIfPresent(removeFinal, path)),
      ),
      Promise.allSettled(
        pendingTemporaryRemovals.map((path) =>
          removeIfPresent(removeTemporary, path),
        ),
      ),
    ]);
    // Let the host finish its other cleanup if only temporary files remain.
    if (temporary.some((result) => result.status === "rejected"))
      globalThis.console.warn(
        "Could not remove a disposable execution session temporary file at shutdown.",
      );
    const errors = published
      .filter((result) => result.status === "rejected")
      .map((result) => result.reason);
    if (errors.length)
      throw new AggregateError(errors, "Could not remove execution fixtures");
  }

  return {
    issueNext() {
      if (disposal || issuing || next === phases.length)
        throw new Error("Unexpected execution fixture renewal");
      const [phase, role] = phases[next];
      const path = join(root, phase + "-session.json");
      const temporary = path + "." + randomUUID();
      issuing = true;
      const operation = (async () => {
        let ownedTemporary = false;
        try {
          const session = await issue(role);
          const file = await open(temporary, "wx", 0o600);
          ownedTemporary = true;
          try {
            await file.writeFile(JSON.stringify(session));
            await file.sync();
          } finally {
            await file.close();
          }
          // The credential file is the runner's acknowledgment. Link without
          // replacing an existing file and advance the phase in this same JS
          // turn, before a subsequent signal handler can execute.
          linkSync(temporary, path);
          written.push(path);
          next++;
        } finally {
          issuing = false;
          if (ownedTemporary) {
            // Cleanup cannot delay the next phase or change publication success.
            try {
              await removeIfPresent(removeTemporary, temporary);
            } catch {
              pendingTemporaryRemovals.push(temporary);
              globalThis.console.warn(
                "Could not remove a disposable execution session temporary file.",
              );
            }
          }
        }
      })();
      pending.add(operation);
      // Shutdown still waits for any outstanding cleanup, including earlier
      // phases, but the renewal guard is released at publication.
      void operation.then(
        () => pending.delete(operation),
        () => pending.delete(operation),
      );
      return operation;
    },
    dispose() {
      disposal ??= removeSessions();
      return disposal;
    },
  };
}
