import { bookingErrors } from "./staging-booking.port.js";

type OfferIdentity = { id: string; bookingId: string; version: number };
type OpenOffer = OfferIdentity & { status: "OPEN"; expiresAt: string };
export type CreatedOffer = OpenOffer & { partnerId: string };
export type PartnerOffer = OpenOffer & {
  serviceId: string;
  startAt: string;
  endAt: string;
};
export type AcceptedOffer = OfferIdentity & {
  status: "ACCEPTED";
  acceptedAt: string;
};

export const dispatchErrors = {
  ...bookingErrors,
  BOOKING_CONFLICT: [409, "The booking is not open for this offer"],
  PARTNER_UNAVAILABLE: [409, "The partner is not available for this visit"],
  OFFER_CONFLICT: [409, "The offer is no longer open"],
} as const;
export class DispatchFailure extends Error {
  constructor(readonly code: keyof typeof dispatchErrors) {
    super(dispatchErrors[code][1]);
  }
}

// Present only in the isolated signed synthetic composition. The adapter
// must enforce fixture eligibility and book/offer ownership inside storage.
export abstract class StagingDispatchPort {
  abstract offer(
    adminId: string,
    input: {
      bookingId: string;
      partnerId: string;
      bookingVersion: number;
      key: string;
    },
  ): Promise<CreatedOffer>;
  abstract list(partnerId: string): Promise<{ offers: [] | [PartnerOffer] }>;
  abstract accept(
    partnerId: string,
    input: { offerId: string; offerVersion: number; key: string },
  ): Promise<AcceptedOffer>;
}
