import { createHash } from "node:crypto";
import {
  DispatchFailure,
  StagingDispatchPort,
} from "./staging-dispatch.port.js";
import type {
  AcceptedOffer,
  CreatedOffer,
  PartnerOffer,
} from "./staging-dispatch.port.js";

type Scope = Readonly<{ adminId: string; partnerId: string; slotId: string }>;
export type Candidate = Readonly<{
  bookingId: string;
  slotId: string;
  guardId: string;
  version: number;
  status: "REQUESTED" | "ASSIGNED";
  cutoff: Date;
}>;
export type Offer = Readonly<{
  id: string;
  bookingId: string;
  partnerId: string;
  version: number;
  status: "OPEN" | "ACCEPTED";
  expiresAt: Date;
}>;
export type Command = Readonly<{ actorId: string; key: string; hash: string }>;

export interface DispatchTransaction {
  // A finished immutable receipt is returned for a matching claim. A change
  // to the target or payload under the same key is an idempotency conflict.
  claimOffer(command: Command): Promise<CreatedOffer | null>;
  claimAccept(command: Command): Promise<AcceptedOffer | null>;
  // These lookup-and-lock operations serialize on the same admission guard as
  // new bookings. Re-read the candidate and offer *after* taking that lock.
  lockBooking(bookingId: string, slotId: string): Promise<Candidate | null>;
  lockOffer(
    offerId: string,
    partnerId: string,
    slotId: string,
  ): Promise<{ offer: Offer; booking: Candidate } | null>;
  now(): Promise<Date>;
  // Implementations must enforce unique offer, reservation and event effects
  // in the database. No callbacks or external work happen inside the commit.
  createOffer(
    command: Command,
    booking: Candidate,
    partnerId: string,
  ): Promise<CreatedOffer>;
  acceptOffer(
    command: Command,
    offer: Offer,
    booking: Candidate,
    now: Date,
  ): Promise<AcceptedOffer>;
}

export interface IsolatedDispatchStore {
  transaction<T>(work: (tx: DispatchTransaction) => Promise<T>): Promise<T>;
  listOpen(partnerId: string, slotId: string): Promise<[] | [PartnerOffer]>;
}

function command(
  actorId: string,
  key: string,
  fields: readonly (string | number)[],
): Command {
  return {
    actorId,
    key,
    hash: createHash("sha256").update(JSON.stringify(fields)).digest("hex"),
  };
}

/** Bounded to the signed synthetic runner, not a general dispatch policy. */
export class IsolatedStagingDispatch extends StagingDispatchPort {
  constructor(
    private readonly store: IsolatedDispatchStore,
    private readonly scope: Scope,
  ) {
    super();
  }

  async offer(
    adminId: string,
    input: Parameters<StagingDispatchPort["offer"]>[1],
  ) {
    if (adminId !== this.scope.adminId) throw new DispatchFailure("FORBIDDEN");
    return this.store.transaction(async (tx) => {
      const claim = command(adminId, input.key, [
        input.bookingId,
        input.partnerId,
        input.bookingVersion,
      ]);
      const previous = await tx.claimOffer(claim);
      if (previous) {
        if (
          previous.bookingId !== input.bookingId ||
          previous.partnerId !== input.partnerId ||
          previous.partnerId !== this.scope.partnerId
        )
          throw new DispatchFailure("SERVICE_UNAVAILABLE");
        return previous;
      }
      if (input.partnerId !== this.scope.partnerId)
        throw new DispatchFailure("PARTNER_UNAVAILABLE");
      const booking = await tx.lockBooking(input.bookingId, this.scope.slotId);
      if (!booking) throw new DispatchFailure("NOT_FOUND");
      const now = await tx.now();
      if (
        booking.status !== "REQUESTED" ||
        booking.version !== input.bookingVersion ||
        booking.cutoff <= now
      )
        throw new DispatchFailure("BOOKING_CONFLICT");
      return tx.createOffer(claim, booking, input.partnerId);
    });
  }

  async list(partnerId: string) {
    if (partnerId !== this.scope.partnerId)
      throw new DispatchFailure("FORBIDDEN");
    return { offers: await this.store.listOpen(partnerId, this.scope.slotId) };
  }

  async accept(
    partnerId: string,
    input: Parameters<StagingDispatchPort["accept"]>[1],
  ) {
    if (partnerId !== this.scope.partnerId)
      throw new DispatchFailure("NOT_FOUND");
    return this.store.transaction(async (tx) => {
      const claim = command(partnerId, input.key, [
        input.offerId,
        input.offerVersion,
      ]);
      const previous = await tx.claimAccept(claim);
      if (previous) {
        if (
          previous.id !== input.offerId ||
          previous.version !== input.offerVersion + 1
        )
          throw new DispatchFailure("SERVICE_UNAVAILABLE");
        return previous;
      }
      const match = await tx.lockOffer(
        input.offerId,
        partnerId,
        this.scope.slotId,
      );
      if (!match) throw new DispatchFailure("NOT_FOUND");
      const { offer, booking } = match;
      if (
        offer.id !== input.offerId ||
        offer.partnerId !== partnerId ||
        offer.bookingId !== booking.bookingId ||
        booking.slotId !== this.scope.slotId
      )
        throw new DispatchFailure("SERVICE_UNAVAILABLE");
      const now = await tx.now();
      if (
        offer.status !== "OPEN" ||
        offer.version !== input.offerVersion ||
        booking.status !== "REQUESTED" ||
        offer.expiresAt <= now ||
        booking.cutoff <= now
      )
        throw new DispatchFailure("OFFER_CONFLICT");
      const receipt = await tx.acceptOffer(claim, offer, booking, now);
      if (
        receipt.id !== offer.id ||
        receipt.bookingId !== booking.bookingId ||
        receipt.version !== offer.version + 1 ||
        receipt.status !== "ACCEPTED"
      )
        throw new DispatchFailure("SERVICE_UNAVAILABLE");
      return receipt;
    });
  }
}
