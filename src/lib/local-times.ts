const zone = "America/Costa_Rica";
const fullDateOptions = { dateStyle: "medium", timeStyle: "short" } as const;

export const costaRicaTime = new Intl.DateTimeFormat("es-CR", { ...fullDateOptions, timeZone: zone });
const dayNumber = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "numeric", day: "numeric" });

function localDay(instant: Date) {
  const parts = Object.fromEntries(dayNumber.formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
  // Encode the calendar date for comparison. This is not a conversion of the time.
  return Date.UTC(parts.year, parts.month - 1, parts.day) / 86400000;
}

const dayLabel = new Intl.DateTimeFormat("es-CR", { day: "numeric", month: "short" });
const hourLabel = new Intl.DateTimeFormat("es-CR", { timeStyle: "short" });
const exactLabel = new Intl.DateTimeFormat("es-CR", fullDateOptions);

export function localMatchTime(instant: Date, now: Date) {
  const offset = localDay(instant) - localDay(now);
  const label = offset === 0 ? "Hoy" : offset === 1 ? "Mañana" : dayLabel.format(instant);
  return {
    short: label + " · " + hourLabel.format(instant),
    exact: exactLabel.format(instant) + " · " + exactLabel.resolvedOptions().timeZone.replaceAll("_", " "),
  };
}
