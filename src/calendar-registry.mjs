import {FixedYearCalendar} from './fixed-year-calendar.mjs';
import {RegnalCalendar} from './regnal-calendar.mjs';

const idPattern = /^[A-Z]+$/;
const datePattern = /^(\d+)(?:-(\d{2}|[1-9]\d{2})(?:-(\d{2}|[1-9]\d{2}))?)?$/;
const monarchPattern = /^\p{L}[\p{L}\p{M}\p{N}\p{P}]*(?: [\p{L}\p{M}\p{N}\p{P}]+)*$/u;

const fieldsByType = new Map([
  ['fixed', ['type', 'monthLengths', 'firstHour', 'anchor', 'endHourExclusive', 'monthNames', 'weekdays', 'weekdayAnchor']],
  ['regnal', ['type', 'civilCalendar', 'reigns']],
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
  const match = typeof value === 'string' ? datePattern.exec(value) : null;
  if (!match || match[0] !== value || (requireDay && match[3] === undefined)) {
    const format = requireDay ? 'year-month-day' : 'year, year-month, or year-month-day';
    throw new RangeError(`${field} must use ${format}`);
  }
  const [, year, month, day] = match;
  return {
    year: Number(year),
    month: month === undefined ? undefined : Number(month),
    day: day === undefined ? undefined : Number(day),
  };
}

function midnight(calendar, date, field) {
  try {
    return calendar.hourRange({...date, precision: 'hour'}).startHour;
  } catch (error) {
    throw new RangeError(`${field} is invalid (${error.message})`, {cause: error});
  }
}

function compileFixed(entry, resolveFixed) {
  const {firstHour, anchor, endHourExclusive, monthLengths} = entry;
  if (!Array.isArray(monthLengths)) throw new TypeError('monthLengths must be an array');
  const hasFirstHour = Object.hasOwn(entry, 'firstHour');
  if (hasFirstHour === Object.hasOwn(entry, 'anchor')) {
    throw new RangeError('Specify exactly one of firstHour and anchor');
  }
  if (hasFirstHour) return new FixedYearCalendar({firstHour, endHourExclusive, monthLengths});

  validateFields(anchor, ['date', 'equals'], 'anchor');
  const localDate = parseDate(anchor.date, 'anchor.date', true);
  const target = typeof anchor.equals === 'string' && /^([A-Z]+) (\S+)$/.exec(anchor.equals);
  if (!target || target[0] !== anchor.equals) {
    throw new RangeError('anchor.equals must give a calendar ID followed by a complete date');
  }
  const [, targetId, targetValue] = target;
  const targetDate = parseDate(targetValue, 'anchor.equals date', true);
  const targetHour = midnight(resolveFixed(targetId, 'anchor.equals'), targetDate, 'anchor.equals');
  const offset = midnight(new FixedYearCalendar({firstHour: 0, monthLengths}), localDate, 'anchor.date');
  const calendar = new FixedYearCalendar({firstHour: targetHour - offset, endHourExclusive, monthLengths});
  if (midnight(calendar, localDate, 'anchor.date') !== targetHour) {
    throw new RangeError('Anchor dates must resolve to the same hour');
  }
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
    if (typeof monarch !== 'string' || monarch !== monarch.trim() || !monarchPattern.test(monarch)) {
      throw new RangeError(`${field} must have a valid monarch name`);
    }
    if (names.has(monarch)) throw new RangeError(`Duplicate monarch "${monarch}"`);
    names.add(monarch);
    return {monarch, ...parseDate(start, `Start of reign for "${monarch}"`)};
  });
  return new RegnalCalendar(civil, starts);
}

/** Validate calendar definitions and resolve their fixed-calendar dependencies. */
export function compileCalendarRegistry(data) {
  validateFields(data, [
    'clock', 'defaultCalendar', 'calendars', 'moon', 'moonriseObservances', 'lunarObservances', 'lunarRitualWindows'
  ], 'Calendar registry');
  if (data.moonriseObservances !== undefined) {
    if (!isRecord(data.moonriseObservances)) throw new TypeError('moonriseObservances must be an object');
    for (const [name, rule] of Object.entries(data.moonriseObservances)) {
      validateFields(rule, ['phase', 'daysAfterMoonrise'], name);
      if (!['full', 'new'].includes(rule.phase) || !Number.isSafeInteger(rule.daysAfterMoonrise)) {
        throw new RangeError(`Moonrise observance "${name}" requires a full or new phase and a whole-day offset`);
      }
    }
  }
  const {clock, defaultCalendar} = data;
  if (!isRecord(data.calendars)) throw new TypeError('calendars must be an object');
  const entries = new Map(Object.entries(data.calendars));
  for (const [id, entry] of entries) {
    if (id !== id.trim() || !idPattern.test(id)) throw new RangeError(`Invalid calendar ID "${id}"`);
    const allowed = fieldsByType.get(entry?.type);
    if (!allowed) throw new RangeError(`Calendar ${id} must have type fixed or regnal`);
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
      const calendar = entry.type === 'fixed' ? compileFixed(entry, resolveFixed) : compileRegnal(entry, resolveFixed);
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

  if (data.lunarObservances !== undefined) {
    if (!isRecord(data.lunarObservances)) throw new TypeError('lunarObservances must be an object');
    for (const [name, rule] of Object.entries(data.lunarObservances)) {
      const field = `Lunar observance "${name}"`;
      validateFields(rule, ['phase', 'sunsetOrdinal', 'daysAfterSunset', 'afterAnnualDate'], field);
      if (!['full', 'new'].includes(rule.phase) || !Number.isSafeInteger(rule.sunsetOrdinal) ||
          rule.sunsetOrdinal < 1 || !Number.isSafeInteger(rule.daysAfterSunset) || rule.daysAfterSunset < 0) {
        throw new RangeError(`${field} requires a full or new phase, a positive sunset ordinal, and a nonnegative whole-day offset`);
      }
      if (rule.afterAnnualDate === undefined) continue;
      const annualField = field + ' annual date';
      validateFields(rule.afterAnnualDate, ['calendar', 'month', 'day'], annualField);
      const {calendar, month, day} = rule.afterAnnualDate;
      if (!Number.isSafeInteger(month) || !Number.isSafeInteger(day)) {
        throw new RangeError(`${annualField} requires a whole-number month and day`);
      }
      midnight(resolveFixed(calendar, annualField), {year: 1, month, day}, annualField);
    }
  }

  if (data.lunarRitualWindows !== undefined) {
    if (!isRecord(data.lunarRitualWindows)) throw new TypeError('lunarRitualWindows must be an object');
    for (const [name, rule] of Object.entries(data.lunarRitualWindows)) {
      const field = `Lunar ritual window "${name}"`;
      validateFields(rule, ['phase', 'extensionHours'], field);
      if (!['full', 'new'].includes(rule.phase) || !Number.isSafeInteger(rule.extensionHours) || rule.extensionHours < 0) {
        throw new RangeError(`${field} requires a full or new phase and a nonnegative whole-hour extension`);
      }
    }
  }

  const regnalOwners = new Map();
  for (const [id, entry] of entries) {
    resolve(id);
    if (entry.type !== 'regnal') continue;
    for (const {monarch} of entry.reigns) {
      const owners = regnalOwners.get(monarch) ?? [];
      owners.push(id);
      regnalOwners.set(monarch, owners);
    }
  }
  return {calendars, clock, defaultCalendar, regnalOwners};
}
