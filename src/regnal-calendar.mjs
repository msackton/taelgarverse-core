import {hoursPerYear} from './fixed-year-calendar.mjs';
import {hoursPerDay} from './calendar-date.mjs';

const precisions = ['year', 'month', 'day', 'hour'];
const civilDateDefaults = [1, 1, 0];

/** Regnal years turn on accession anniversaries and use the base calendar's months and days. */
export class RegnalCalendar {
  #civilCalendar;
  #civilFirstHour;
  #reigns;

  constructor(civilCalendar, reignStarts) {
    if (!Array.isArray(reignStarts) || reignStarts.length === 0) {
      throw new RangeError('A regnal calendar requires at least one reign');
    }
    this.#civilCalendar = civilCalendar;
    this.#civilFirstHour = civilCalendar.hourRange({year: 1, dayOfYear: 1, precision: 'hour'}).startHour;
    this.#reigns = reignStarts.map(({monarch, year, month, day, dayOfYear}) => {
      const civilYearStart = civilCalendar.hourRange({year, dayOfYear: 1, precision: 'hour'}).startHour;
      const precision = day !== undefined || dayOfYear !== undefined ? 'day' : month !== undefined ? 'month' : 'year';
      const possible = civilCalendar.hourRange({year, month, day, dayOfYear, precision});
      // Each civil midnight in the recorded period is a possible accession.
      const lastDayOffset = Math.floor((possible.endHourExclusive - possible.startHour - 1) / hoursPerDay);
      return {
        monarch,
        civilYearStart,
        earliestAccession: possible.startHour,
        latestAccession: possible.startHour + lastDayOffset * hoursPerDay,
      };
    });
    for (let index = 1; index < this.#reigns.length; index++) {
      const previous = this.#reigns[index - 1];
      const next = this.#reigns[index];
      if (previous.latestAccession >= next.earliestAccession) {
        throw new RangeError(`Accession periods for ${previous.monarch} and ${next.monarch} must be chronological and disjoint`);
      }
    }
  }

  dateCandidatesAtHour(cyHour) {
    const civilDate = this.#civilCalendar.dateAtHour(cyHour);
    if (civilDate === null) return [];
    const label = civilDate.dayOfYear === undefined ? civilDate
      : {civilDayOfYear: civilDate.dayOfYear, hour: civilDate.hour};

    const candidates = [];
    for (const [index, {monarch, earliestAccession, latestAccession}] of this.#reigns.entries()) {
      if (cyHour < earliestAccession) break;
      if (cyHour >= (this.#reigns[index + 1]?.latestAccession ?? Infinity)) continue;

      const earliestYear = Math.max(1, Math.floor((cyHour - latestAccession) / hoursPerYear) + 1);
      const latestYear = Math.floor((cyHour - earliestAccession) / hoursPerYear) + 1;
      for (let year = earliestYear; year <= latestYear; year++) {
        candidates.push({...label, year, monarch});
      }
    }
    return candidates;
  }

  dateAtHour(cyHour) {
    const candidates = this.dateCandidatesAtHour(cyHour);
    return this.#certainLabel(cyHour, candidates);
  }

  #certainLabel(hour, candidates) {
    // Before the first ruler's latest possible accession, the calendar itself
    // may not exist yet, even if only one named ruler could hold the throne.
    return candidates.length === 1 && hour >= this.#reigns[0].latestAccession ? candidates[0] : null;
  }

  projectRange({startHour, endHourExclusive}) {
    if (!Number.isSafeInteger(startHour) || startHour < 0 || !Number.isSafeInteger(endHourExclusive) ||
        startHour >= endHourExclusive) {
      throw new RangeError('Expected a nonempty CY hour range');
    }
    const lastHour = endHourExclusive - 1;
    const firstCandidates = this.dateCandidatesAtHour(startHour);
    const lastCandidates = this.dateCandidatesAtHour(lastHour);
    const first = this.#certainLabel(startHour, firstCandidates);
    const last = this.#certainLabel(lastHour, lastCandidates);
    const coveredStart = Math.max(startHour, this.#reigns[0].earliestAccession);
    const coveredEnd = Math.min(endHourExclusive, this.#civilCalendar.endHourExclusive ?? Infinity);
    const coveredHours = coveredStart < coveredEnd ? {startHour: coveredStart, endHourExclusive: coveredEnd} : null;

    const hasAmbiguity = this.#reigns.some(({earliestAccession, latestAccession}, index) => {
      const uncertaintyWidth = latestAccession - earliestAccession;
      if (uncertaintyWidth === 0) return false;
      const start = Math.max(startHour, earliestAccession);
      const end = Math.min(coveredEnd, this.#reigns[index + 1]?.latestAccession ?? Infinity);
      if (start >= end) return false;

      // Each uncertain anniversary starts a window of the same width as the
      // accession. Check this window and the start of the next one.
      const offset = (start - earliestAccession) % hoursPerYear;
      return offset < uncertaintyWidth || end - start > hoursPerYear - offset;
    });
    if (hasAmbiguity) {
      return {status: 'ambiguous', first, last, firstCandidates, lastCandidates, coveredHours};
    }
    const status = coveredHours === null ? 'unavailable' : first && last ? 'ok' : 'partial';
    return {status, first, last, coveredHours};
  }

  resolveRegnal({year, monarch, month, day, dayOfYear, hour, precision}) {
    if (dayOfYear !== undefined) throw new RangeError('Regnal dates use the month and day of their civil calendar');
    const reignIndex = this.#reigns.findIndex(reign => reign.monarch === monarch);
    if (reignIndex < 0 || !Number.isSafeInteger(year) || year < 1) {
      throw new RangeError('Invalid regnal year or monarch');
    }
    const civilFields = [month, day, hour];
    const requiredFields = precisions.indexOf(precision);
    if (requiredFields < 0 || civilFields.some((value, index) => index < requiredFields
      ? !Number.isInteger(value)
      : value !== undefined && value !== civilDateDefaults[index])) {
      throw new RangeError('Invalid regnal date or hour');
    }

    const civilRange = precision === 'year'
      ? null
      : this.#civilCalendar.hourRange({year: 1, month, day, hour, precision});
    const {civilYearStart, earliestAccession, latestAccession} = this.#reigns[reignIndex];
    const next = this.#reigns[reignIndex + 1];
    const baseHour = civilYearStart + (year - 1) * hoursPerYear;
    if (!Number.isSafeInteger(baseHour) || baseHour >= Number.MAX_SAFE_INTEGER) {
      throw new RangeError('Date exceeds the exact CY hour range');
    }

    // The earliest and latest possible anniversaries bound the union and intersection
    // of all possible regnal-year intervals. A successor cuts off each of those windows.
    // Keep offsets relative to the civil year's first hour until the range check.
    const possibleStart = earliestAccession - civilYearStart;
    const certainStart = latestAccession - civilYearStart;
    const civilEnd = this.#civilCalendar.endHourExclusive ?? Infinity;
    const possibleEnd = Math.min(certainStart + hoursPerYear, (next?.latestAccession ?? civilEnd) - baseHour);
    const certainEnd = Math.min(possibleStart + hoursPerYear, (next?.earliestAccession ?? civilEnd) - baseHour);
    const windows = civilRange ? [0, hoursPerYear].map(offset => ({
      startHour: Math.max(possibleStart, civilRange.startHour - this.#civilFirstHour + offset),
      endHourExclusive: Math.min(possibleEnd, civilRange.endHourExclusive - this.#civilFirstHour + offset),
    })) : [{startHour: possibleStart, endHourExclusive: possibleEnd}];
    const ranges = windows.filter(({startHour, endHourExclusive}) => startHour < endHourExclusive);
    if (!ranges.length) throw new RangeError('Date falls outside the regnal reign');
    if (ranges.at(-1).endHourExclusive > Number.MAX_SAFE_INTEGER - baseHour) {
      throw new RangeError('Date exceeds the exact CY hour range');
    }
    if (ranges.length === 2 && ranges[0].endHourExclusive === ranges[1].startHour) {
      const laterRange = ranges.pop();
      ranges[0].endHourExclusive = laterRange.endHourExclusive;
    }

    const uncertain = ranges.some(({startHour, endHourExclusive}) => startHour < certainStart || endHourExclusive > certainEnd);
    return {
      ranges: ranges.map(({startHour, endHourExclusive}) => ({
        startHour: baseHour + startHour,
        endHourExclusive: baseHour + endHourExclusive,
      })),
      uncertain,
    };
  }
}
