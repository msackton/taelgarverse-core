const hoursPerDay = 24;
const daysPerYear = 365;
export const hoursPerYear = daysPerYear * hoursPerDay;

/** Numeric dates in a 365-day reckoning. Its historical end, if known, is exclusive. */
export class FixedYearCalendar {
  #firstHour;
  #endHourExclusive;
  #monthLengths;

  constructor({firstHour, endHourExclusive, monthLengths}) {
    if (!Number.isSafeInteger(firstHour) || firstHour < 0 || firstHour >= Number.MAX_SAFE_INTEGER ||
        (endHourExclusive !== undefined && (!Number.isSafeInteger(endHourExclusive) || endHourExclusive <= firstHour))) {
      throw new RangeError('Invalid calendar lifetime in CY hours');
    }
    const months = [...monthLengths];
    if (!months.every(days => Number.isSafeInteger(days) && days > 0) ||
        months.reduce((total, days) => total + days, 0) !== daysPerYear) {
      throw new RangeError('Calendar months must cover a 365-day year');
    }
    this.#firstHour = firstHour;
    this.#endHourExclusive = endHourExclusive;
    this.#monthLengths = months;
  }

  get endHourExclusive() {
    return this.#endHourExclusive;
  }

  hourRange({year, month = 1, day = 1, hour = 0, precision}) {
    const monthDays = this.#monthLengths[month - 1];
    if (!Number.isSafeInteger(year) || year < 1 || !Number.isInteger(month) || !monthDays ||
        !Number.isInteger(day) || day < 1 || day > monthDays ||
        !Number.isInteger(hour) || hour < 0 || hour >= hoursPerDay) {
      throw new RangeError('Invalid calendar date or hour');
    }
    const daysBeforeMonth = this.#monthLengths.slice(0, month - 1).reduce((total, days) => total + days, 0);
    const startHour = this.#firstHour + (year - 1) * hoursPerYear + (daysBeforeMonth + day - 1) * hoursPerDay + hour;
    const widths = {hour: 1, day: hoursPerDay, month: monthDays * hoursPerDay, year: hoursPerYear};
    const nominalEnd = startHour + widths[precision];
    const endHourExclusive = Math.min(nominalEnd, this.#endHourExclusive ?? Infinity);
    if (startHour >= endHourExclusive) throw new RangeError('Date falls after the end of the calendar');
    if (!Number.isSafeInteger(endHourExclusive)) throw new RangeError('Date exceeds the exact CY hour range');
    return {startHour, endHourExclusive};
  }

  dateAtHour(cyHour) {
    if (!Number.isSafeInteger(cyHour) || cyHour < 0 || cyHour >= Number.MAX_SAFE_INTEGER) {
      throw new RangeError('CY hour must be a nonnegative integer below Number.MAX_SAFE_INTEGER');
    }
    if (cyHour < this.#firstHour || cyHour >= (this.#endHourExclusive ?? Number.MAX_SAFE_INTEGER)) return null;

    // Normalize JavaScript's -0 to the same label as hour 0.
    const elapsed = Math.abs(cyHour - this.#firstHour);
    const year = Math.floor(elapsed / hoursPerYear) + 1;
    let dayOfYear = Math.floor((elapsed % hoursPerYear) / hoursPerDay);
    let month = 1;
    while (dayOfYear >= this.#monthLengths[month - 1]) {
      dayOfYear -= this.#monthLengths[month - 1];
      month++;
    }
    return {year, month, day: dayOfYear + 1, hour: elapsed % hoursPerDay};
  }

  projectRange({startHour, endHourExclusive}) {
    if (startHour >= endHourExclusive) throw new RangeError('Expected a nonempty CY hour range');
    const first = this.dateAtHour(startHour);
    const last = this.dateAtHour(endHourExclusive - 1);
    const start = Math.max(startHour, this.#firstHour);
    const end = Math.min(endHourExclusive, this.#endHourExclusive ?? Infinity);
    const coveredHours = start < end ? {startHour: start, endHourExclusive: end} : null;
    const status = coveredHours === null ? 'unavailable' : first && last ? 'ok' : 'partial';
    return {status, first, last, coveredHours};
  }
}
