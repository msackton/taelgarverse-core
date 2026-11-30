import {compileCalendarRegistry} from './calendar-registry.mjs';

export const calendarDefinitionsPath = 'Background/Calendar Definitions.json';

// Only the numeric part has a grammar. The registry supplies calendar IDs and ruler names.
const datePattern = /^(?:([A-Z]+) )?(\d+)(?:-(\d{2}|[1-9]\d{2})(?:-(\d{2}|[1-9]\d{2})(?:[ T](\d{2}):00)?)?)?(?: (.+))?$/u;

export function createCalendarBackend(data) {
  const {clock, defaultCalendar, calendars, regnalOwners} = compileCalendarRegistry(data);

  function definition(id) {
    const calendar = calendars.get(id);
    if (!calendar) throw new RangeError('Unknown calendar: ' + String(id));
    return calendar;
  }

  function inferCalendar(monarch) {
    if (!monarch) return defaultCalendar;
    const owners = regnalOwners.get(monarch);
    if (!owners?.length) throw new RangeError('Unknown regnal name: ' + monarch);
    if (owners.length > 1) throw new RangeError('Use a calendar prefix for ' + monarch + ': ' + owners.join(', '));
    return owners[0];
  }

  function resolveDate(value) {
    if (typeof value !== 'string' && !Number.isSafeInteger(value)) {
      throw new TypeError('Expected a date string or an integer year');
    }
    const match = datePattern.exec(String(value).trim());
    if (!match) throw new RangeError('Invalid calendar date: ' + value);
    const [, prefix, yearText, monthText, dayText, hourText, monarch] = match;
    const calendar = prefix ?? inferCalendar(monarch);
    const model = definition(calendar);
    const precision = hourText !== undefined ? 'hour' : dayText ? 'day' : monthText ? 'month' : 'year';
    const date = {
      year: Number(yearText), month: Number(monthText ?? 1), day: Number(dayText ?? 1), hour: Number(hourText ?? 0), precision
    };
    if (model.resolveRegnal) {
      if (!monarch) throw new RangeError(calendar + ' requires a regnal name');
      const {ranges, uncertain} = model.resolveRegnal({...date, monarch});
      const bounds = ranges.length === 1 ? ranges[0] : {startHour: null, endHourExclusive: null};
      return {value, calendar, precision, monarch, year: date.year, ...bounds, ranges, uncertain};
    }
    if (monarch) throw new RangeError(calendar + ' does not use regnal names');
    return {value, calendar, precision, ...model.hourRange(date)};
  }

  function dateAtHour(hour, calendar = clock) {
    return definition(calendar).dateAtHour(hour);
  }

  function dateCandidatesAtHour(hour, calendar = clock) {
    const model = definition(calendar);
    if (model.dateCandidatesAtHour) return model.dateCandidatesAtHour(hour);
    const date = model.dateAtHour(hour);
    return date ? [date] : [];
  }

  function convertDate(value, target) {
    const source = resolveDate(value);
    const model = definition(target);
    if (!source.ranges) return {...source, target, ...model.projectRange(source)};

    // A regnal input constrains its own target label even when its date is uncertain.
    const ownLabel = hour => model.dateCandidatesAtHour(hour)
      .find(date => date.monarch === source.monarch && date.year === source.year);
    const segments = source.ranges.map(bounds => {
      const projection = target === source.calendar
        ? {status: 'ok', first: ownLabel(bounds.startHour), last: ownLabel(bounds.endHourExclusive - 1), coveredHours: bounds}
        : model.projectRange(bounds);
      return {...bounds, ...projection};
    });
    const covered = segments.map(segment => segment.coveredHours).filter(Boolean);
    let status = 'ok';
    if (!covered.length) status = 'unavailable';
    else if (segments.some(part => part.status === 'partial' || part.status === 'unavailable')) status = 'partial';
    else if (source.uncertain || segments.length > 1 || segments[0].status === 'ambiguous') status = 'ambiguous';
    if (segments.length === 1) return {...source, target, ...segments[0], status};
    return {
      ...source, target, status, first: segments[0].first, last: segments.at(-1).last,
      coveredHours: covered.length === 1 ? covered[0] : null, segments
    };
  }

  return {resolveDate, dateAtHour, dateCandidatesAtHour, convertDate};
}

export function parseVaultCalendar(text) {
  try {
    const data = JSON.parse(text);
    return {data, backend: createCalendarBackend(data)};
  } catch (cause) {
    throw new Error(calendarDefinitionsPath + ': ' + cause.message, {cause});
  }
}

export async function readVaultCalendar(readText) {
  let text;
  try {
    text = await readText(calendarDefinitionsPath);
  } catch (cause) {
    throw new Error('Cannot read ' + calendarDefinitionsPath + ': ' + cause.message, {cause});
  }
  return parseVaultCalendar(text);
}
