import assert from "node:assert/strict";
import test from "node:test";
import {
  formatStagingVisitTime,
  formatStagingVisitWindow,
} from "../app/staging-booking-time.ts";

// Both Romanized preview locales also use en-IN for dates and times.
const locales = ["en-IN", "hi-IN", "gu-IN"];

function formatDateAndTime(locale, value) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));
}

test("a standalone deadline includes its India time zone", () => {
  const deadline = "2026-12-31T18:45:00Z";
  for (const locale of locales) {
    assert.equal(
      formatStagingVisitTime(locale, deadline),
      `${formatDateAndTime(locale, deadline)} IST`,
    );
  }
});

test("a visit crossing midnight in India includes both dates", () => {
  const starts = "2026-12-31T18:15:00Z";
  const ends = "2026-12-31T18:45:00Z";
  // Both timestamps have the same UTC date but fall in different IST years.
  for (const locale of locales) {
    assert.equal(
      formatStagingVisitWindow(locale, starts, ends),
      `${formatDateAndTime(locale, starts)} – ${formatDateAndTime(locale, ends)} IST`,
    );
  }
});

test("a visit on one date in India keeps the end time compact", () => {
  const starts = "2026-12-31T23:45:00Z";
  const ends = "2027-01-01T00:15:00Z";
  // The UTC date changes but both times fall on January 1 in India.
  for (const locale of locales) {
    const end = new Intl.DateTimeFormat(locale, {
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(new Date(ends));
    assert.equal(
      formatStagingVisitWindow(locale, starts, ends),
      `${formatDateAndTime(locale, starts)} – ${end} IST`,
    );
  }
});
