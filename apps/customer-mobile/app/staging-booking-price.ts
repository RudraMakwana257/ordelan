/**
 * The isolated catalogue displays only INR and uses Indian presentation locales.
 * iOS Hermes does not guarantee NumberFormat.formatToParts. Format the whole
 * rupees with the portable Number method and preserve paise as exact digits.
 */
export function formatStagingPrice(locale: string, paise: string): string {
  const text = paise.padStart(3, "0");
  const whole = text.slice(0, -2);
  const rupees = Number(whole);
  const integers = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const digits = new Intl.NumberFormat(locale, {
    useGrouping: false,
    maximumFractionDigits: 0,
  });
  const localize = (value: string) =>
    [...value].map((digit) => digits.format(Number(digit))).join("");
  const formattedWhole = Number.isSafeInteger(rupees)
    ? integers.format(rupees)
    : localize(whole);
  return `₹${formattedWhole}.${localize(text.slice(-2))}`;
}
