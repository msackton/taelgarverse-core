export const daysPerYear = 365;
export const hoursPerDay = 24;

const datePattern = /^(?:(?<calendar>[A-Z]+) )?(?<year>\d+)(?:(?:-(?<month>\d{2}|[1-9]\d{2})(?:-(?<day>\d{2}|[1-9]\d{2}))?)|\/(?<dayOfYear>\d{1,3}))?(?:[ T](?<hour>\d{2}):00)?(?: (?<monarch>.+))?$/u;
const dynasticDatePattern = /^(?<dynasty>\p{L}.*?) (?<date>\d[\d/-]*(?:[ T]\d{2}:00)?)$/u;

export function parseCalendarDate(text) {
  const match = datePattern.exec(text);
  if (!match || match[0] !== text) return null;
  const {calendar, monarch, year, month, day, dayOfYear, hour} = match.groups;
  if (hour !== undefined && day === undefined && dayOfYear === undefined) return null;
  const precision = hour !== undefined ? 'hour' : day || dayOfYear ? 'day' : month ? 'month' : 'year';
  const number = value => value === undefined ? undefined : Number(value);
  return {calendar, monarch, year: Number(year), month: number(month), day: number(day),
    dayOfYear: number(dayOfYear), hour: number(hour), precision};
}

export function parseDynasticDate(text) {
  const match = dynasticDatePattern.exec(text);
  if (!match || match[0] !== text) return null;
  const date = parseCalendarDate(match.groups.date);
  return date && {...date, dynasty: match.groups.dynasty};
}

export function isDayOfYear(value) {
  return Number.isInteger(value) && value >= 1 && value <= daysPerYear;
}

export function validateYearDays(days, field) {
  if (!Array.isArray(days) || days.some(day => !isDayOfYear(day)) || new Set(days).size !== days.length) {
    throw new RangeError(`${field} must list unique day-of-year numbers from 1 through ${daysPerYear}`);
  }
}
