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

/** Use the same India-local visit display before acceptance and after assignment. */
export function formatTestVisitTime(value: string, locale: OfferLocale) {
  const tag = locale.endsWith("-Latn") ? "en-IN" : locale + "-IN";
  return (
    new Intl.DateTimeFormat(tag, {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(value)) + " IST"
  );
}

export function getExecutionVisitDetails(
  job: Readonly<{ startAt: string; endAt: string }>,
  locale: OfferLocale,
) {
  const labels = offerCopy[locale][0];
  return {
    service: labels[3],
    visitLabel: labels[4],
    start: formatTestVisitTime(job.startAt, locale),
    end: formatTestVisitTime(job.endAt, locale),
  };
}
