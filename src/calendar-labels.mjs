const pad = number => String(number).padStart(2, '0');

export function formatCalendarDate(date, id, definition, compact, endDay) {
  const ordinal = date.dayOfYear ?? date.civilDayOfYear;
  const monthName = definition.monthNames?.[date.month - 1];
  const dayNumber = monthName ? String(date.day) : pad(date.day);
  const days = endDay === undefined ? dayNumber : dayNumber + '–' + (monthName ? endDay : pad(endDay));
  const day = ordinal !== undefined
    ? definition.dayLabels?.[ordinal] ?? 'Day ' + ordinal
    : monthName
      ? (compact ? monthName.slice(0, 3) : monthName) + ' ' + days
      : pad(date.month) + '-' + days;
  if (compact) return day;
  if (date.monarch) return day + ' · ' + date.year + ' ' + date.monarch;
  if (date.dynasty) return date.dynasty + ' ' + date.year + ' · ' + day;
  if (ordinal !== undefined) return id + ' ' + date.year + ' · ' + day;
  return monthName ? day + ', ' + date.year + ' ' + id : id + ' ' + date.year + '-' + day;
}

export function createCalendarLabels(backend, data) {
  const ids = Object.keys(data.calendars);
  function formatRange(from, through, target, {compact = false, uncertainStart = false, uncertainEnd = false} = {}) {
    const definition = data.calendars[target];
    if (!ids.includes(target)) throw new RangeError('Unknown calendar: ' + target);
    const displayDefinition = definition.civilCalendar ? data.calendars[definition.civilCalendar] : definition;
    let range;
    try {
      const start = backend.resolveDate(from);
      const end = from === through ? start : backend.resolveDate(through);
      range = backend.projectRange({startHour: start.startHour, endHourExclusive: end.endHourExclusive}, target);
    } catch (error) {
      if (error instanceof RangeError) return null;
      throw error;
    }
    if (range.status !== 'ok') return null;
    // Compare complete labels so different years are still distinct when
    // their shortened month and day labels happen to match.
    const first = formatCalendarDate(range.first, target, displayDefinition, false);
    const last = formatCalendarDate(range.last, target, displayDefinition, false);
    if (first === last) {
      const label = compact ? formatCalendarDate(range.first, target, displayDefinition, true) : first;
      return uncertainStart || uncertainEnd ? '(' + label + ')' : label;
    }
    const start = range.first, end = range.last;
    if (!uncertainStart && !uncertainEnd && start.month !== undefined && start.month === end.month &&
        start.year === end.year && start.dynasty === end.dynasty && start.monarch === end.monarch) {
      return formatCalendarDate(start, target, displayDefinition, compact, end.day);
    }
    const left = uncertainStart ? '(' + first + ')' : first;
    const right = uncertainEnd ? '(' + last + ')' : last;
    return left + ' – ' + right;
  }
  return {ids, formatRange};
}
