export const pilotPublicContent = {
  brand: "Ordelan",
  status: "private-pilot-preparation",
  statusLabel: "Private pilot preparation",
  heading: "A small home-services pilot is being prepared.",
  summary:
    "Services and service areas are still being validated. Booking is not available on this website.",
  nextUpdate:
    "Approved service areas, support hours, prices, policies and access instructions will appear here before customers are invited.",
  privacyNote:
    "This page does not collect contact, location or booking details.",
  bookingEnabled: false,
  formsEnabled: false,
  analyticsEnabled: false,
  indexingEnabled: false,
  publishedServices: [],
  publishedServiceAreas: [],
  appStoreLinks: [],
} as const;

export function pilotRobotsRules() {
  return {
    userAgent: "*",
    ...(pilotPublicContent.indexingEnabled
      ? { allow: "/" as const }
      : { disallow: "/" as const }),
  };
}
