import assert from "node:assert/strict";
import test from "node:test";
import {
  formatStagingVisitTime,
  formatStagingVisitWindow,
} from "../app/staging-booking-time.ts";

test("a visit crossing midnight in India includes both dates", () => {
  const starts = "2026-12-31T18:15:00Z";
  const ends = "2026-12-31T18:45:00Z";
  // Both timestamps have the same UTC date but fall in different IST years.
  for (const locale of ["en-IN", "hi-IN", "gu-IN"]) {
    assert.equal(
      formatStagingVisitWindow(locale, starts, ends),
      `${formatStagingVisitTime(locale, starts)} – ${formatStagingVisitTime(locale, ends)}`,
    );
  }
});

test("a visit on one date in India keeps the end time compact", () => {
  const starts = "2026-12-31T23:45:00Z";
  const ends = "2027-01-01T00:15:00Z";
  // The UTC date changes but both times fall on January 1 in India.
  for (const locale of ["en-IN", "hi-IN", "gu-IN"]) {
    const end = new Intl.DateTimeFormat(locale, {
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(new Date(ends));
    assert.equal(
      formatStagingVisitWindow(locale, starts, ends),
      `${formatStagingVisitTime(locale, starts)} – ${end}`,
    );
  }
});
