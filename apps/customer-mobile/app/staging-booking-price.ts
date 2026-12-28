/**
 * The isolated catalogue displays only INR and uses Indian presentation locales.
 * Apply Indian grouping directly so it survives an Intl locale fallback.
 * Use the portable Number formatter for individual digits to keep paise exact.
 */
export function formatStagingPrice(locale: string, paise: string): string {
  const text = paise.padStart(3, "0");
  const whole = text.slice(0, -2);
  const digits = new Intl.NumberFormat(locale, {
    useGrouping: false,
    maximumFractionDigits: 0,
  });
  const localize = (value: string) =>
    [...value].map((digit) => digits.format(Number(digit))).join("");
  const formattedWhole = formatIndianInteger(whole, localize);
  return `₹${formattedWhole}.${localize(text.slice(-2))}`;
}

function formatIndianInteger(
  whole: string,
  localize: (value: string) => string,
): string {
  // Indian grouping uses three digits at the end and pairs to their left.
  // Group the string before localizing its digits to avoid rounding any rupees.
  const groups = [whole.slice(-3)];
  for (let end = whole.length - 3; end > 0; end -= 2) {
    groups.push(whole.slice(Math.max(0, end - 2), end));
  }
  return groups.reverse().map(localize).join(",");
}
