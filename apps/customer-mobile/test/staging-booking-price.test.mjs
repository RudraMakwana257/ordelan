import assert from "node:assert/strict";
import test from "node:test";
import { formatStagingPrice } from "../app/staging-booking-price.ts";

test("formatting without formatToParts uses Numbers at the Intl boundary and preserves exact paise", () => {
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
      }
    };
    for (const locale of ["en-IN", "hi-IN", "gu-IN"]) {
      assert.equal(formatStagingPrice(locale, "5"), "₹0.05");
      assert.equal(formatStagingPrice(locale, "60000"), "₹600.00");
      assert.equal(
        formatStagingPrice(locale, "900719925474099199"),
        "₹9,00,71,99,25,47,40,991.99",
      );
      assert.equal(
        formatStagingPrice(locale, "900719925474099201"),
        "₹9,00,71,99,25,47,40,992.01",
      );
      assert.equal(
        formatStagingPrice(locale, "9223372036854775807"),
        "₹92,23,37,20,36,85,47,758.07",
      );
    }
    assert.equal(formatStagingPrice("en-IN", "60050"), "₹600.50");
    assert.equal(formatStagingPrice("en-IN", "12345678"), "₹1,23,456.78");
  } finally {
    Intl.NumberFormat = original;
  }
});

test("preview prices retain Indian grouping when Intl falls back to a Western locale", () => {
  const original = Intl.NumberFormat;
  try {
    Intl.NumberFormat = class {
      constructor(_locale, options) {
        this.format = new original("en-US", options).format;
      }
    };
    assert.equal(formatStagingPrice("gu-IN", "123456789"), "₹12,34,567.89");
    assert.equal(
      formatStagingPrice("gu-IN", "9223372036854775807"),
      "₹92,23,37,20,36,85,47,758.07",
    );
  } finally {
    Intl.NumberFormat = original;
  }
});
