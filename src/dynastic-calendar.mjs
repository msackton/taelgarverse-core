import {FixedYearCalendar, hoursPerYear} from './fixed-year-calendar.mjs';

/** A fixed calendar whose year number resets on New Year at each new dynasty. */
export class DynasticCalendar {
  #calendar;
  #dynasties;

  constructor(monthLengths, dynasties) {
    const firstHour = dynasties[0].startHour;
    this.#calendar = new FixedYearCalendar({firstHour, monthLengths});
    this.#dynasties = dynasties.map(({name, startHour}, index) => {
      if (index > 0 && startHour <= dynasties[index - 1].startHour) {
        throw new RangeError('Dynasties must start in chronological order');
      }
      const elapsed = startHour - firstHour;
      if (elapsed % hoursPerYear !== 0) throw new RangeError(`${name} must start on the first day of a dynastic year`);
      return {name, firstYear: elapsed / hoursPerYear + 1};
    });
  }

  resolveDynastic({dynasty, year, month, day, hour, dayOfYear, precision}) {
    if (dayOfYear !== undefined) throw new RangeError('Dynastic dates use months and days');
    const index = this.#dynasties.findIndex(({name}) => name === dynasty);
    if (index === -1 || !Number.isSafeInteger(year) || year < 1) {
      throw new RangeError('Unknown dynasty or invalid dynastic year');
    }
    const absoluteYear = this.#dynasties[index].firstYear + year - 1;
    if (absoluteYear >= (this.#dynasties[index + 1]?.firstYear ?? Infinity)) {
      throw new RangeError('Date falls after the end of the dynasty');
    }
    return this.#calendar.hourRange({year: absoluteYear, month, day, hour, precision});
  }

  #label(date) {
    if (!date) return null;
    let index = this.#dynasties.length - 1;
    while (date.year < this.#dynasties[index].firstYear) index--;
    const {name: dynasty, firstYear} = this.#dynasties[index];
    return {...date, year: date.year - firstYear + 1, dynasty};
  }

  dateAtHour(hour) {
    return this.#label(this.#calendar.dateAtHour(hour));
  }

  projectRange(range) {
    const projected = this.#calendar.projectRange(range);
    return {...projected, first: this.#label(projected.first), last: this.#label(projected.last)};
  }
}
