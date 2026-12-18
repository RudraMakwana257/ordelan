import { offerCopy } from "./offer-copy.ts";
import type { OfferLocale } from "./offer-copy.ts";
import type { OfferState } from "./offer-flow.ts";

type OfferDetailState = Extract<OfferState, { offer: unknown }>;

const acceptedAtLabel: Record<OfferLocale, string> = {
  en: "Accepted at",
  hi: "स्वीकार करने का समय",
  gu: "સ્વીકારનો સમય",
  "hi-Latn": "Accept karne ka samay",
  "gu-Latn": "Svikaryano samay",
};

export function getOfferTiming(state: OfferDetailState, locale: OfferLocale) {
  if (state.kind === "accepted") {
    return {
      label: acceptedAtLabel[locale],
      timestamp: state.receipt.acceptedAt,
    };
  }
  return { label: offerCopy[locale][0][5], timestamp: state.offer.expiresAt };
}
