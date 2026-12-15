type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

export type RecoverableAttempt = {
  readonly quote: { readonly id: string; readonly version: number };
  readonly key: string;
};

export type BookingRecovery =
  | { readonly kind: "pending"; readonly attempt: RecoverableAttempt }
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
      value.kind === "pending" &&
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
          kind: "pending",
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

function sameAttempt(
  current: BookingRecovery | null,
  attempt: RecoverableAttempt,
) {
  return (
    current?.kind === "pending" &&
    current.attempt.key === attempt.key &&
    current.attempt.quote.id === attempt.quote.id.toLowerCase() &&
    current.attempt.quote.version === attempt.quote.version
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
  attempt: RecoverableAttempt,
  mode: "fresh" | "retry",
  send: (attempt: RecoverableAttempt) => Promise<Booking>,
  isDefinitivelyRejected: (cause: unknown) => boolean,
): Promise<Booking> {
  return recovery.exclusive(async () => {
    const current = await recovery.load();
    if (mode === "retry") {
      if (!sameAttempt(current, attempt)) throw new BookingRecoveryOccupied();
    } else {
      if (
        current !== null &&
        (current.kind !== "rejected" || current.key === attempt.key)
      )
        throw new BookingRecoveryOccupied();
      // Do not contact the server until a process restart can recover this request.
      await recovery.save({ kind: "pending", attempt });
    }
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
      }
      throw error;
    }
    // If a write fails, leave our original pending intent available for replay.
    if (!sameAttempt(await recovery.load(), attempt))
      throw new BookingRecoveryOccupied();
    await recovery.save({ kind: "receipt", bookingId: receipt.id });
    return receipt;
  });
}
