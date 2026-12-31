const bootstrapTimeoutMs = 15_000;

export type BootstrapStage = "read-session" | "consume-session" | "configure";

export class NativeBookingBootstrapError extends Error {
  readonly stage: BootstrapStage;

  constructor(stage: BootstrapStage, cause?: unknown) {
    super(`Test session unavailable (${stage})`, { cause });
    this.stage = stage;
  }
}

type GenerationStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

const pendingGenerations = new Map<string, Promise<number>>();

export async function reserveNativeBookingGeneration(
  storage: GenerationStorage,
  scope: string,
  signal: AbortSignal,
): Promise<number> {
  const counterKey = `ordelan:ci:key-generation:${encodeURIComponent(scope)}`;
  const previous = pendingGenerations.get(counterKey) ?? Promise.resolve();
  const pending = previous.then(reserve, reserve);
  pendingGenerations.set(counterKey, pending);
  try {
    return await pending;
  } finally {
    if (pendingGenerations.get(counterKey) === pending)
      pendingGenerations.delete(counterKey);
  }

  async function reserve() {
    if (signal.aborted) throw new NativeBookingBootstrapError("configure");
    // A cancelled read cannot block the scope indefinitely. Once a write
    // starts, however, keep the queue slot until storage confirms its outcome.
    const read = storage.getItem(counterKey);
    let onAbort: (() => void) | undefined;
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(new NativeBookingBootstrapError("configure"));
      signal.addEventListener("abort", onAbort, { once: true });
      if (signal.aborted) onAbort();
    });
    let current: string | null;
    try {
      current = await Promise.race([read, aborted]);
    } finally {
      if (onAbort) signal.removeEventListener("abort", onAbort);
    }
    if (signal.aborted) throw new NativeBookingBootstrapError("configure");
    const storedGeneration = Number(current ?? "0");
    const generation = storedGeneration + 1;
    // A missing key starts a new counter. A stored key must use our write format.
    if (
      !Number.isSafeInteger(generation) ||
      (current !== null &&
        (storedGeneration < 1 || String(storedGeneration) !== current))
    )
      throw new Error("Invalid fixture request generation");
    await storage.setItem(counterKey, String(generation));
    return generation;
  }
}

// The Customer preview has one private session slot in this JS runtime.
let pendingSessionClaim: symbol | undefined;

export async function bootstrapNativeBooking<Connection>({
  read,
  consume,
  configure,
}: {
  read: () => Promise<string | null>;
  consume: () => Promise<void>;
  configure: (raw: string, signal: AbortSignal) => Promise<Connection>;
}): Promise<Connection> {
  if (pendingSessionClaim !== undefined)
    throw new NativeBookingBootstrapError("read-session");
  const claim = Symbol();
  pendingSessionClaim = claim;
  const controller = new AbortController();
  let stage: BootstrapStage = "read-session";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new NativeBookingBootstrapError(stage));
      controller.abort();
      // A late read cannot consume input. An unfinished removal still owns it.
      if (stage === "read-session") releaseClaim();
    }, bootstrapTimeoutMs);
  });
  try {
    return await Promise.race([prepare(), deadline]);
  } catch (cause) {
    if (cause instanceof NativeBookingBootstrapError) throw cause;
    throw new NativeBookingBootstrapError(stage, cause);
  } finally {
    clearTimeout(timer);
  }

  function releaseClaim() {
    if (pendingSessionClaim === claim) pendingSessionClaim = undefined;
  }

  async function prepare() {
    let raw: string | null;
    try {
      raw = await read();
      if (controller.signal.aborted || raw === null)
        throw new NativeBookingBootstrapError(stage);
      stage = "consume-session";
      await consume();
      if (controller.signal.aborted)
        throw new NativeBookingBootstrapError(stage);
    } finally {
      releaseClaim();
    }
    stage = "configure";
    return configure(raw, controller.signal);
  }
}

/** A remounted preview can join startup while its private session is being obtained. */
export function shareNativeBookingBootstrap<Connection, Update>(
  start: (notify: (update: Update) => void) => Promise<Connection>,
) {
  type Listener = (update: Update) => void;
  let pending:
    | { ready: Promise<Connection>; listeners: Set<Listener> }
    | undefined;

  return (listener: Listener) => {
    if (!pending) {
      const listeners = new Set<Listener>();
      const ready = Promise.resolve().then(() =>
        start((update) => {
          for (const report of listeners) report(update);
        }),
      );
      pending = { ready, listeners };
      const clear = () => {
        pending = undefined;
      };
      void ready.then(clear, clear);
    }

    const { ready, listeners } = pending;
    listeners.add(listener);
    return { ready, cancel: () => listeners.delete(listener) };
  };
}
