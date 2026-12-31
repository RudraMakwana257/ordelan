const timeZone = "Asia/Kolkata";
const timeZoneLabel = "IST";

function visitTimeFormatter(locale: string, includeDate: boolean) {
  return new Intl.DateTimeFormat(locale, {
    timeStyle: "short",
    ...(includeDate ? { dateStyle: "medium" } : {}),
    timeZone,
  });
}

export function formatStagingVisitTime(locale: string, value: string): string {
  return `${visitTimeFormatter(locale, true).format(new Date(value))} ${timeZoneLabel}`;
}

export function formatStagingVisitWindow(
  locale: string,
  startAt: string,
  endAt: string,
): string {
  const start = new Date(startAt);
  const end = new Date(endAt);
  const dates = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone,
  });
  const dateAndTime = visitTimeFormatter(locale, true);
  const endTime =
    dates.format(start) === dates.format(end)
      ? visitTimeFormatter(locale, false)
      : dateAndTime;
  return `${dateAndTime.format(start)} – ${endTime.format(end)} ${timeZoneLabel}`;
}
