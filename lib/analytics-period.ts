const day = 86_400_000;

function parseDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && dateString(time) === value ? time : NaN;
}

function dateString(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

export function analyticsPeriod(from: string, to: string) {
  const start = parseDate(from);
  const end = parseDate(to) + day;
  const duration = end - start;
  if (!Number.isFinite(duration) || duration < day || duration > 366 * day || from < "0002-01-01" || to > "9998-12-31") return null;
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString(), previous: new Date(start - duration).toISOString() };
}

export function recentAnalyticsDates(days: number, now = Date.now()) {
  return { from: dateString(now - (days - 1) * day), to: dateString(now) };
}
