// Consume the disposable fixture before opening the flow. Concurrent mounts
// share a single in-memory result, never a second read of persistent storage.
export function createOneTimeSessionReader(
  read: () => Promise<string | null>,
  consume: () => Promise<void>,
) {
  let session: Promise<string> | undefined;
  return () =>
    (session ??= (async () => {
      const raw = await read();
      if (!raw) throw new Error("No disposable Partner session");
      await consume();
      return raw;
    })());
}
