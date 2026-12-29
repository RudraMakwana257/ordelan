import assert from "node:assert/strict";
import test from "node:test";
import { offerCopy } from "./offer-copy.ts";
import {
  formatTestVisitTime,
  getExecutionVisitDetails,
  getOfferTiming,
} from "./offer-timing.ts";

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

test("resumed jobs label both IST endpoints and preserve the year boundary", () => {
  const visitLabels = {
    en: ["Visit start", "Visit end"],
    hi: ["विज़िट शुरू होने का समय", "विज़िट खत्म होने का समय"],
    gu: ["મુલાકાત શરૂ થવાનો સમય", "મુલાકાત પૂરી થવાનો સમય"],
    "hi-Latn": ["Visit shuru hone ka samay", "Visit khatam hone ka samay"],
    "gu-Latn": ["Mulakat sharu thavano samay", "Mulakat puri thavano samay"],
  };
  const visit = {
    startAt: "2029-12-31T18:20:00Z",
    endAt: "2029-12-31T18:50:00Z",
  };
  for (const locale of Object.keys(offerCopy)) {
    const tag = locale.endsWith("-Latn") ? "en-IN" : locale + "-IN";
    const expected = new Intl.DateTimeFormat(tag, {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    const [startLabel, endLabel] = visitLabels[locale];
    const details = getExecutionVisitDetails(visit, locale);
    assert.deepEqual(details, {
      service: offerCopy[locale][0][3],
      visitLabel: offerCopy[locale][0][4],
      startLabel,
      endLabel,
      start: expected.format(new Date(visit.startAt)) + " IST",
      end: expected.format(new Date(visit.endAt)) + " IST",
    });
    assert.notEqual(details.start, details.end);
    assert.equal(details.start, formatTestVisitTime(visit.startAt, locale));
    assert.equal(details.end, formatTestVisitTime(visit.endAt, locale));
    const sameInstant = getExecutionVisitDetails(
      { ...visit, endAt: visit.startAt },
      locale,
    );
    assert.equal(sameInstant.start, sameInstant.end);
    assert.notEqual(sameInstant.startLabel, sameInstant.endLabel);
    const years = [visit.startAt, visit.endAt].map(
      (time) =>
        expected
          .formatToParts(new Date(time))
          .find(({ type }) => type === "year").value,
    );
    const number = new Intl.NumberFormat(tag, { useGrouping: false });
    assert.deepEqual(years, [number.format(2029), number.format(2030)]);
  }
});
