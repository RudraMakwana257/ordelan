import assert from "node:assert/strict";
import test from "node:test";
import { formatStagingPrice } from "../app/staging-booking-price.ts";

test("formatting uses only Numbers at the Intl boundary and preserves exact paise", () => {
  const original = Intl.NumberFormat;
  const wrap = (method) => (number) => {
    assert.equal(typeof number, "number");
    return method(number);
  };
  try {
    Intl.NumberFormat = class {
      constructor(...args) {
        const formatter = new original(...args);
        this.format = wrap(formatter.format);
        this.formatToParts = wrap(formatter.formatToParts.bind(formatter));
      }
    };
    assert.equal(formatStagingPrice("en-IN", "5"), "₹0.05");
    assert.equal(formatStagingPrice("en-IN", "60050"), "₹600.50");
    assert.equal(formatStagingPrice("en-IN", "12345678"), "₹1,23,456.78");
    assert.equal(
      formatStagingPrice("en-IN", "9223372036854775807"),
      "₹92233720368547758.07",
    );
  } finally {
    Intl.NumberFormat = original;
  }
});
