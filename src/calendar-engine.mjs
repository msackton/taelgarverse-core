import {compileCalendarRegistry} from './calendar-registry.mjs';
import {parseCalendarDate, parseDynasticDate} from './calendar-date.mjs';

export const calendarDefinitionsPath = '_tools/Config/Calendar Definitions.json';

export function createCalendarBackend(data) {
  const {clock, defaultCalendar, calendars, regnalOwners, dynastyOwners} = compileCalendarRegistry(data);

  function definition(id) {
    const calendar = calendars.get(id);
    if (!calendar) throw new RangeError('Unknown calendar: ' + String(id));
    return calendar;
  }

  function inferCalendar(name, ownersByName, field) {
    const owners = ownersByName.get(name);
    if (!owners?.length) throw new RangeError('Unknown ' + field + ': ' + name);
    if (owners.length > 1) throw new RangeError('Use a calendar prefix for ' + name + ': ' + owners.join(', '));
    return owners[0];
  }

  function resolveDynastic(value, date, prefix) {
    const {dynasty, year, precision} = date;
    const calendar = prefix ?? inferCalendar(dynasty, dynastyOwners, 'dynasty');
    return {value, calendar, dynasty, year, precision, ...definition(calendar).resolveDynastic(date)};
  }

  function resolveDate(value) {
    if (typeof value !== 'string' && !Number.isSafeInteger(value)) {
      throw new TypeError('Expected a date string or an integer year');
    }
    const text = String(value).trim();
    const explicit = /^([A-Z]+) /.exec(text)?.[1];
    if (calendars.get(explicit)?.resolveDynastic) {
      const namedDate = parseDynasticDate(text.slice(explicit.length + 1));
      if (!namedDate) throw new RangeError(explicit + ' requires a dynasty followed by its date');
      return resolveDynastic(value, namedDate, explicit);
    }
    const date = parseCalendarDate(text);
    if (!date || (date.calendar && !calendars.has(date.calendar))) {
      const namedDate = parseDynasticDate(text);
      if (namedDate && dynastyOwners.has(namedDate.dynasty)) return resolveDynastic(value, namedDate);
    }
    if (!date) throw new RangeError('Invalid calendar date: ' + value);
    const {calendar: prefix, monarch, precision} = date;
    const calendar = prefix ?? (monarch ? inferCalendar(monarch, regnalOwners, 'regnal name') : defaultCalendar);
    const model = definition(calendar);
    if (model.resolveRegnal) {
      if (!monarch) throw new RangeError(calendar + ' requires a regnal name');
      const {ranges, uncertain} = model.resolveRegnal(date);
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

  function projectRange(range, target) {
    return definition(target).projectRange(range);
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

  return {resolveDate, dateAtHour, dateCandidatesAtHour, projectRange, convertDate};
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
