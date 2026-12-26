// Match the disposable Customer simulator bootstrap deadline.
const sessionSetupTimeoutMs = 15_000;

// Consume the disposable fixture before opening the flow. Concurrent mounts
// share a single in-memory result, never a second read of persistent storage.
export function createOneTimeSessionReader(
  read: () => Promise<string | null>,
  consume: () => Promise<void>,
) {
  let session: Promise<string> | undefined;
  return () =>
    (session ??= (async () => {
      let expired = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          expired = true;
          reject(new Error("Partner session setup timed out"));
        }, sessionSetupTimeoutMs);
      });
      try {
        return await Promise.race([readAndConsume(), deadline]);
      } finally {
        clearTimeout(timer);
      }

      async function readAndConsume() {
        const raw = await read();
        if (expired || !raw) throw new Error("No disposable Partner session");
        await consume();
        return raw;
      }
    })());
}
