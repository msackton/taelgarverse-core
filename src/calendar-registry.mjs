import {FixedYearCalendar} from './fixed-year-calendar.mjs';
import {RegnalCalendar} from './regnal-calendar.mjs';
import {DynasticCalendar} from './dynastic-calendar.mjs';
import {daysPerYear, hoursPerDay, parseCalendarDate, validateYearDays} from './calendar-date.mjs';

const idPattern = /^[A-Z]+$/;
const namePattern = /^\p{L}[\p{L}\p{M}\p{N}\p{P}]*(?: [\p{L}\p{M}\p{N}\p{P}]+)*$/u;

const fieldsByType = new Map([
  ['fixed', ['type', 'monthLengths', 'anchor', 'lastDate', 'monthNames', 'weekdays', 'weekdayAnchor',
    'daysOutsideMonths', 'daysOutsideWeek', 'dayLabels']],
  ['regnal', ['type', 'civilCalendar', 'reigns']],
  ['dynastic', ['type', 'monthLengths', 'monthNames', 'dynasties']],
]);

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateFields(value, allowed, field) {
  if (!isRecord(value)) throw new TypeError(`${field} must be an object`);
  const unknown = Object.keys(value).find(key => !allowed.includes(key));
  if (unknown !== undefined) throw new RangeError(`${field} has an unknown field "${unknown}"`);
}

function parseDate(value, field, requireDay = false) {
  const date = typeof value === 'string' ? parseCalendarDate(value) : null;
  if (!date || date.calendar || date.monarch || date.precision === 'hour' || (requireDay && date.precision !== 'day')) {
    const format = requireDay ? 'a complete local date' : 'a local year, month, or day';
    throw new RangeError(`${field} must give ${format} (use year-month-day or year/day-of-year for a day)`);
  }
  return date;
}

function midnight(calendar, date, field) {
  try {
    return calendar.hourRange({...date, precision: 'hour'}).startHour;
  } catch (error) {
    throw new RangeError(`${field} is invalid (${error.message})`, {cause: error});
  }
}

function referencedMidnight(reference, resolveFixed, field) {
  validateFields(reference, ['calendar', 'date'], field);
  const date = parseDate(reference.date, field + '.date', true);
  const calendar = resolveFixed(reference.calendar, field + '.calendar');
  return midnight(calendar, date, field + '.date');
}

function validNames(names) {
  return Array.isArray(names) && names.length > 0 &&
    names.every(name => typeof name === 'string' && name.trim() === name && name.length);
}

function validateMonthNames({monthLengths, monthNames}) {
  if (monthNames !== undefined && (!validNames(monthNames) || monthNames.length !== monthLengths.length)) {
    throw new RangeError('monthNames must give one name per month');
  }
}

function validatePresentation(entry, calendar, firstHour) {
  const {weekdays, weekdayAnchor, daysOutsideMonths = [], daysOutsideWeek = [], dayLabels = {}} = entry;
  validateMonthNames(entry);
  validateYearDays(daysOutsideWeek, 'daysOutsideWeek');
  if (!isRecord(dayLabels)) throw new TypeError('dayLabels must be an object');
  const specialDays = new Set([...daysOutsideMonths, ...daysOutsideWeek].map(String));
  for (const [day, label] of Object.entries(dayLabels)) {
    if (!specialDays.has(day) || typeof label !== 'string' || !label.trim()) {
      throw new RangeError('Each day label must name a day outside a month or week');
    }
  }
  if (weekdays === undefined && weekdayAnchor === undefined) return;
  validateFields(weekdayAnchor, ['date', 'weekday'], 'weekdayAnchor');
  if (!validNames(weekdays) || new Set(weekdays).size !== weekdays.length || !weekdays.includes(weekdayAnchor.weekday)) {
    throw new RangeError('A calendar needs unique weekdays and a weekdayAnchor naming one of them');
  }
  const weekdayDate = parseDate(weekdayAnchor.date, 'weekdayAnchor.date', true);
  const weekdayHour = midnight(calendar, weekdayDate, 'weekdayAnchor.date');
  const dayOfYear = (weekdayHour - firstHour) / hoursPerDay % daysPerYear + 1;
  if (daysOutsideWeek.includes(dayOfYear)) throw new RangeError('weekdayAnchor.date must have a weekday');
}

function compileFixed(entry, resolveFixed, isClock) {
  const {anchor, lastDate, monthLengths, daysOutsideMonths} = entry;
  if (isClock && (anchor !== undefined || lastDate !== undefined)) {
    throw new RangeError('The clock starts at hour zero and cannot have an anchor or lastDate');
  }
  const layout = {monthLengths, daysOutsideMonths};
  const template = new FixedYearCalendar({firstHour: 0, ...layout});
  let localDate, targetHour, firstHour = 0;
  if (!isClock) {
    validateFields(anchor, ['date', 'equals'], 'anchor');
    localDate = parseDate(anchor.date, 'anchor.date', true);
    targetHour = referencedMidnight(anchor.equals, resolveFixed, 'anchor.equals');
    firstHour = targetHour - midnight(template, localDate, 'anchor.date');
  }
  const endHourExclusive = lastDate === undefined ? undefined :
    firstHour + template.hourRange(parseDate(lastDate, 'lastDate', true)).endHourExclusive;
  const calendar = isClock ? template : new FixedYearCalendar({firstHour, endHourExclusive, ...layout});
  if (localDate && midnight(calendar, localDate, 'anchor.date') !== targetHour) {
    throw new RangeError('Anchor dates must resolve to the same hour');
  }
  validatePresentation(entry, calendar, firstHour);
  return calendar;
}

function compileRegnal({civilCalendar, reigns}, resolveFixed) {
  const civil = resolveFixed(civilCalendar, 'civilCalendar');
  if (!Array.isArray(reigns) || !reigns.length) throw new TypeError('reigns must be a nonempty array');
  const names = new Set();
  const starts = Array.from(reigns, (reign, index) => {
    const field = `Reign ${index + 1}`;
    validateFields(reign, ['monarch', 'start'], field);
    const {monarch, start} = reign;
    if (typeof monarch !== 'string' || monarch !== monarch.trim() || !namePattern.test(monarch)) {
      throw new RangeError(`${field} must have a valid monarch name`);
    }
    if (names.has(monarch)) throw new RangeError(`Duplicate monarch "${monarch}"`);
    names.add(monarch);
    return {...parseDate(start, `Start of reign for "${monarch}"`), monarch};
  });
  return new RegnalCalendar(civil, starts);
}

function compileDynastic(entry, resolveFixed) {
  if (!Array.isArray(entry.dynasties) || !entry.dynasties.length) throw new TypeError('dynasties must be a nonempty array');
  const names = new Set();
  const starts = entry.dynasties.map((dynasty, index) => {
    const field = `Dynasty ${index + 1}`;
    validateFields(dynasty, ['name', 'yearOne'], field);
    const {name, yearOne} = dynasty;
    if (typeof name !== 'string' || name !== name.trim() || !namePattern.test(name)) {
      throw new RangeError(`${field} must have a valid dynasty name`);
    }
    if (names.has(name)) throw new RangeError(`Duplicate dynasty "${name}"`);
    names.add(name);
    return {name, startHour: referencedMidnight(yearOne, resolveFixed, `${field}.yearOne`)};
  });
  const calendar = new DynasticCalendar(entry.monthLengths, starts);
  validateMonthNames(entry);
  return calendar;
}

function addOwner(owners, name, id) {
  const ids = owners.get(name) ?? [];
  ids.push(id);
  owners.set(name, ids);
}

/** Validate calendar definitions and resolve their fixed-calendar dependencies. */
export function compileCalendarRegistry(data) {
  validateFields(data, ['clock', 'defaultCalendar', 'calendars', 'moon'], 'Calendar registry');
  const {clock, defaultCalendar} = data;
  if (!isRecord(data.calendars)) throw new TypeError('calendars must be an object');
  const entries = new Map(Object.entries(data.calendars));
  for (const [id, entry] of entries) {
    if (id !== id.trim() || !idPattern.test(id)) throw new RangeError(`Invalid calendar ID "${id}"`);
    const allowed = fieldsByType.get(entry?.type);
    if (!allowed) throw new RangeError(`Calendar ${id} must have type fixed, regnal, or dynastic`);
    validateFields(entry, allowed, `Calendar ${id}`);
  }

  const calendars = new Map();
  const resolving = new Set();

  function resolveFixed(id, field) {
    if (typeof id !== 'string') throw new TypeError(`${field} must give a calendar ID`);
    const entry = entries.get(id);
    if (!entry) throw new RangeError(`${field} references unknown calendar "${id}"`);
    if (entry.type !== 'fixed') throw new RangeError(`${field} must reference a fixed calendar (received "${id}")`);
    return resolve(id);
  }

  function resolve(id) {
    if (calendars.has(id)) return calendars.get(id);
    if (resolving.has(id)) {
      throw new RangeError(`Calendar dependency cycle (${[...resolving, id].join(' -> ')})`);
    }
    const entry = entries.get(id);
    resolving.add(id);
    try {
      let calendar;
      switch (entry.type) {
        case 'fixed': calendar = compileFixed(entry, resolveFixed, id === clock); break;
        case 'regnal': calendar = compileRegnal(entry, resolveFixed); break;
        case 'dynastic': calendar = compileDynastic(entry, resolveFixed); break;
      }
      calendars.set(id, calendar);
      return calendar;
    } catch (error) {
      throw new RangeError(`Calendar ${id} (${error.message})`, {cause: error});
    } finally {
      resolving.delete(id);
    }
  }

  const universal = resolveFixed(clock, 'clock');
  if (!universal.dateAtHour(0) || !universal.dateAtHour(Number.MAX_SAFE_INTEGER - 1)) {
    throw new RangeError('clock must cover the full hour range from hour zero');
  }
  resolveFixed(defaultCalendar, 'defaultCalendar');

  const regnalOwners = new Map();
  const dynastyOwners = new Map();
  for (const [id, entry] of entries) {
    resolve(id);
    for (const {monarch} of entry.reigns ?? []) addOwner(regnalOwners, monarch, id);
    for (const {name} of entry.dynasties ?? []) addOwner(dynastyOwners, name, id);
  }
  return {calendars, clock, defaultCalendar, regnalOwners, dynastyOwners};
}
