import { languages } from "@ordelan/ui-mobile/catalogue-copy";
import type { CatalogueLocale } from "@ordelan/ui-mobile/catalogue-copy";

/** Web radio navigation follows the visible order and wraps at both ends. */
export function nextCatalogueRadioLocale(
  current: CatalogueLocale,
  key: string,
): CatalogueLocale | undefined {
  const index = languages.findIndex(({ id }) => id === current);
  if (index === -1) return undefined;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return languages[(index + 1) % languages.length]?.id;
    case "ArrowLeft":
    case "ArrowUp":
      return languages[(index + languages.length - 1) % languages.length]?.id;
    case "Home":
      return languages[0].id;
    case "End":
      return languages[languages.length - 1]?.id;
    default:
      return undefined;
  }
}

/** The dock switches screens rather than submitting a booking or showing tabs. */
export function catalogueNavigationState(current: boolean, web: boolean) {
  return web
    ? { "aria-current": current ? ("page" as const) : undefined }
    : { accessibilityState: { selected: current } };
}
