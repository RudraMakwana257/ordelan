import assert from "node:assert/strict";
import test from "node:test";
import { offerCopy } from "./offer-copy.ts";
import { getOfferTiming } from "./offer-timing.ts";

const offer = { expiresAt: "2026-12-19T04:30:00Z" };
const receipt = { acceptedAt: "2026-12-18T23:45:00Z" };

test("the deadline remains visible until the server confirms acceptance", () => {
  for (const locale of Object.keys(offerCopy)) {
    for (const kind of ["open", "sending", "uncertain"]) {
      assert.deepEqual(getOfferTiming({ kind, offer }, locale), {
        label: offerCopy[locale][0][5],
        timestamp: offer.expiresAt,
      });
    }
  }
});

test("a verified acceptance uses the receipt timestamp and a localized label", () => {
  const labels = {
    en: "Accepted at",
    hi: "स्वीकार करने का समय",
    gu: "સ્વીકારનો સમય",
    "hi-Latn": "Accept karne ka samay",
    "gu-Latn": "Svikaryano samay",
  };
  for (const [locale, label] of Object.entries(labels)) {
    assert.deepEqual(
      getOfferTiming({ kind: "accepted", offer, receipt }, locale),
      {
        label,
        timestamp: receipt.acceptedAt,
      },
    );
  }
});
