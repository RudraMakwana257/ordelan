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
    const generation = Number((await storage.getItem(counterKey)) ?? "0") + 1;
    if (signal.aborted) throw new NativeBookingBootstrapError("configure");
    if (!Number.isSafeInteger(generation) || generation < 1)
      throw new Error("Invalid fixture request generation");
    await storage.setItem(counterKey, String(generation));
    return generation;
  }
}

export async function bootstrapNativeBooking<Connection>({
  read,
  consume,
  configure,
}: {
  read: () => Promise<string | null>;
  consume: () => Promise<void>;
  configure: (raw: string, signal: AbortSignal) => Promise<Connection>;
}): Promise<Connection> {
  const controller = new AbortController();
  let stage: BootstrapStage = "read-session";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new NativeBookingBootstrapError(stage));
      controller.abort();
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

  async function prepare() {
    const raw = await read();
    if (controller.signal.aborted || raw === null)
      throw new NativeBookingBootstrapError(stage);
    stage = "consume-session";
    await consume();
    if (controller.signal.aborted) throw new NativeBookingBootstrapError(stage);
    stage = "configure";
    return configure(raw, controller.signal);
  }
}
