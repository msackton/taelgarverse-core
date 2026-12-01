// Header and publication callers use DR comparison keys. Resolve qualified
// values on the vault clock before applying those callers' boundary policies.
export function isCalendarExpression(value) {
  return typeof value === 'string' && (/^[A-Za-z]/.test(value.trim()) && !/^unknown$/i.test(value.trim()) ||
    /^\d+\/|^\d+[ -].*[A-Za-z]/.test(value.trim()));
}

export function calendarBoundary(backend, value, latest) {
  if (!backend) return undefined;
  try {
    const date = backend.resolveDate(value);
    const ranges = date.ranges ?? [date];
    const hour = latest ? ranges.at(-1).endHourExclusive - 1 : ranges[0].startHour;
    const dr = backend.dateAtHour(hour, 'DR');
    const epoch = backend.resolveDate('DR 1-01-01').startHour;
    const day = Math.floor((hour - epoch) / 24);
    const key = dr ? dr.year * 10000 + dr.month * 100 + dr.day : undefined;
    return {day, key, year: dr?.year, label: String(value)};
  } catch {
    return undefined;
  }
}
