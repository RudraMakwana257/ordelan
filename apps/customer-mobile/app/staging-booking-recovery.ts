type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

export type RecoverableAttempt = {
  readonly quote: { readonly id: string; readonly version: number };
  readonly key: string;
};

export type BookingRecovery =
  | {
      readonly kind: "locked" | "retryable";
      readonly attempt: RecoverableAttempt;
    }
  | { readonly kind: "rejected"; readonly key: string }
  | { readonly kind: "receipt"; readonly bookingId: string };

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const requestKey = /^[A-Za-z0-9_-]{1,128}$/;

function parseRecovery(value: unknown): BookingRecovery {
  if (typeof value === "object" && value !== null && "kind" in value) {
    if (
      value.kind === "rejected" &&
      "key" in value &&
      typeof value.key === "string" &&
      requestKey.test(value.key)
    ) {
      return { kind: "rejected", key: value.key };
    }
    if (
      value.kind === "receipt" &&
      "bookingId" in value &&
      typeof value.bookingId === "string" &&
      uuid.test(value.bookingId)
    ) {
      return { kind: "receipt", bookingId: value.bookingId.toLowerCase() };
    }
    if (
      (value.kind === "pending" ||
        value.kind === "locked" ||
        value.kind === "retryable") &&
      "attempt" in value &&
      typeof value.attempt === "object" &&
      value.attempt !== null &&
      "key" in value.attempt &&
      typeof value.attempt.key === "string" &&
      requestKey.test(value.attempt.key) &&
      "quote" in value.attempt
    ) {
      const quote = value.attempt.quote;
      if (
        typeof quote === "object" &&
        quote !== null &&
        "id" in quote &&
        typeof quote.id === "string" &&
        uuid.test(quote.id) &&
        "version" in quote &&
        typeof quote.version === "number" &&
        Number.isInteger(quote.version) &&
        quote.version >= 1 &&
        quote.version <= 2_147_483_647
      ) {
        return {
          // Legacy pending records never recorded an explicit retry decision.
          kind: value.kind === "retryable" ? "retryable" : "locked",
          attempt: {
            key: value.attempt.key,
            quote: { id: quote.id.toLowerCase(), version: quote.version },
          },
        };
      }
    }
  }
  throw new Error("Cannot safely restore the test booking");
}

// AsyncStorage is shared by the previews in this app JS runtime. Per-scope
// coordination prevents two mounts from treating the same empty slot as theirs.
const queuesByStorage = new WeakMap<Storage, Map<string, Promise<unknown>>>();

const rejectedByStorage = new WeakMap<Storage, Map<string, string>>();

export class BookingPreparationStorageBlocked extends Error {
  constructor(cause: unknown) {
    super("The local test booking record could not be prepared", { cause });
  }
}

export class BookingRejectionStorageBlocked extends Error {
  readonly storageError: unknown;

  constructor(rejection: unknown, storageError: unknown) {
    super(
      "The request was rejected but its local record could not be updated",
      {
        cause: rejection,
      },
    );
    this.storageError = storageError;
  }
}

export class BookingRecoveryOccupied extends Error {
  constructor() {
    super(
      "Another request or receipt already occupies this test booking scope",
    );
  }
}

export function preferredReopenId(
  explicit?: string,
  settled?: string,
): string | undefined {
  return (explicit ?? settled)?.toLowerCase();
}

function sameAttempt(current: RecoverableAttempt, attempt: RecoverableAttempt) {
  return (
    current.key === attempt.key &&
    current.quote.id === attempt.quote.id.toLowerCase() &&
    current.quote.version === attempt.quote.version
  );
}

/** Scope is a non-secret, stable identifier for this trusted issuer/API/customer tuple. */
export function createBookingRecovery(storage: Storage, scope: string) {
  const storageKey = `ordelan:isolated-booking:v1:${encodeURIComponent(scope)}`;
  const queues =
    queuesByStorage.get(storage) ?? new Map<string, Promise<unknown>>();
  queuesByStorage.set(storage, queues);
  const rejected = rejectedByStorage.get(storage) ?? new Map<string, string>();
  rejectedByStorage.set(storage, rejected);

  async function persistRejection(key: string) {
    await storage.setItem(
      storageKey,
      JSON.stringify({ kind: "rejected", key }),
    );
    if (rejected.get(storageKey) === key) rejected.delete(storageKey);
  }
  return {
    exclusive<T>(work: () => Promise<T>) {
      const previous = queues.get(storageKey) ?? Promise.resolve();
      const next = previous.then(work, work);
      queues.set(storageKey, next);
      return next.finally(() => {
        if (queues.get(storageKey) === next) queues.delete(storageKey);
      });
    },
    async load(): Promise<BookingRecovery | null> {
      const rejectedKey = rejected.get(storageKey);
      if (rejectedKey !== undefined)
        return { kind: "rejected", key: rejectedKey };
      const raw = await storage.getItem(storageKey);
      return raw === null ? null : parseRecovery(JSON.parse(raw) as unknown);
    },
    async save(value: BookingRecovery) {
      // Flush a known rejection before replacing it with another pending send.
      const rejectedKey = rejected.get(storageKey);
      if (rejectedKey !== undefined) await persistRejection(rejectedKey);
      await storage.setItem(storageKey, JSON.stringify(parseRecovery(value)));
    },
    async finishRejection() {
      const rejectedKey = rejected.get(storageKey);
      if (rejectedKey !== undefined) await persistRejection(rejectedKey);
    },
    async reject(key: string) {
      // Block other mounts even if the durable write is temporarily unavailable.
      rejected.set(storageKey, key);
      await persistRejection(key);
    },
  };
}

export async function sendRecoverableBooking<Booking extends { id: string }>(
  recovery: ReturnType<typeof createBookingRecovery>,
  requestedAttempt: RecoverableAttempt,
  mode: "fresh" | "retry",
  send: (attempt: RecoverableAttempt) => Promise<Booking>,
  isDefinitivelyRejected: (cause: unknown) => boolean,
): Promise<Booking> {
  // Storage and the POST must use the same intent even if the caller updates it.
  const {
    key,
    quote: { id, version },
  } = requestedAttempt;
  const attempt: RecoverableAttempt = { key, quote: { id, version } };
  return recovery.exclusive(async () => {
    let current: BookingRecovery | null;
    try {
      current = await recovery.load();
    } catch (cause) {
      throw new BookingPreparationStorageBlocked(cause);
    }
    if (mode === "retry") {
      if (
        current?.kind !== "retryable" ||
        !sameAttempt(current.attempt, attempt)
      )
        throw new BookingRecoveryOccupied();
    } else {
      if (
        current !== null &&
        (current.kind !== "rejected" || current.key === attempt.key)
      )
        throw new BookingRecoveryOccupied();
    }
    // Disarm replay before every POST. If the app exits or storage fails before
    // classifying the outcome, a remount cannot send the attempt or replace it.
    try {
      await recovery.save({ kind: "locked", attempt });
    } catch (cause) {
      throw new BookingPreparationStorageBlocked(cause);
    }
    const authorizeRetry = async () => {
      try {
        await recovery.save({ kind: "retryable", attempt });
      } catch {
        // Reload the durable record, without offering an unauthorized Retry.
        throw new BookingRecoveryOccupied();
      }
    };
    let receipt: Booking;
    try {
      receipt = await send(attempt);
    } catch (error) {
      if (isDefinitivelyRejected(error)) {
        // The exclusive section already proved ownership before send, and no
        // other preview can write this scope until it exits. Do not perform a
        // fallible re-read before revoking a definitively rejected attempt.
        try {
          await recovery.reject(attempt.key);
        } catch (storageError) {
          throw new BookingRejectionStorageBlocked(error, storageError);
        }
      } else {
        await authorizeRetry();
      }
      throw error;
    }
    // A validated success can safely replay the same idempotency key if the
    // receipt write fails and a retry decision can still be persisted.
    try {
      await recovery.save({ kind: "receipt", bookingId: receipt.id });
    } catch (error) {
      // A rejected write may already have stored the receipt. Reconcile it
      // under the same scope lock before permitting another send.
      let stored: BookingRecovery | null;
      try {
        stored = await recovery.load();
      } catch {
        throw new BookingRecoveryOccupied();
      }
      if (
        stored?.kind === "receipt" &&
        stored.bookingId === receipt.id.toLowerCase()
      )
        return receipt;
      if (stored?.kind !== "locked" || !sameAttempt(stored.attempt, attempt))
        throw new BookingRecoveryOccupied();
      await authorizeRetry();
      throw error;
    }
    return receipt;
  });
}
