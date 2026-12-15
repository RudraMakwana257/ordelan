/** Format exact paise without passing BigInt to Hermes Intl.NumberFormat. */
export function formatStagingPrice(locale: string, paise: string): string {
  const text = paise.padStart(3, "0");
  const whole = text.slice(0, -2);
  const rupees = Number(whole);
  const currency = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "INR",
  });
  const digits = new Intl.NumberFormat(locale, { useGrouping: false });
  const fraction = [...text.slice(-2)]
    .map((digit) => digits.format(Number(digit)))
    .join("");
  // Outside the exact Number range, use the currency pattern without grouping
  // and insert the exact localized digits rather than rounding the amount.
  const exact = Number.isSafeInteger(rupees);
  return currency
    .formatToParts(exact ? rupees : 0)
    .map((part) => {
      if (part.type === "fraction") return fraction;
      if (part.type === "integer" && !exact)
        return [...whole].map((digit) => digits.format(Number(digit))).join("");
      return part.value;
    })
    .join("");
}
