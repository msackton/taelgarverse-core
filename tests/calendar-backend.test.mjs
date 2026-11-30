import test from 'node:test';
import assert from 'node:assert/strict';
import {convertDate,dateAtHour,resolveDate} from './helpers/calendar.mjs';
import {FixedYearCalendar} from '../src/fixed-year-calendar.mjs';

const DAY = 24;
const YEAR = 365 * DAY;
const CY_MONTH = 73 * DAY;
const CY_5881 = 5880 * YEAR;
const DR_MARCH_17_OFFSET = (31 + 28 + 16) * DAY;
const DR_1 = CY_5881 - 1747 * YEAR - DR_MARCH_17_OFFSET;

const point = (year, month, day, hour = 0) => ({year, month, day, hour});
const range = (startHour, endHourExclusive) => ({startHour, endHourExclusive});

function assertResolution(value, calendar, precision, startHour, endHourExclusive) {
  const resolved = resolveDate(value);
  assert.equal(resolved.value, value);
  assert.deepEqual(
    {
      calendar: resolved.calendar,
      precision: resolved.precision,
      startHour: resolved.startHour,
      endHourExclusive: resolved.endHourExclusive
    },
    {calendar, precision, startHour, endHourExclusive},
    String(value)
  );
}

function assertConversion(value, target, expected) {
  const converted = convertDate(value, target);
  assert.equal(converted.value, value);
  assert.equal(converted.target, target);
  const {status, precision, startHour, endHourExclusive, first, last, coveredHours} = converted;
  assert.deepEqual(
    {status, precision, startHour, endHourExclusive, first, last, coveredHours},
    {coveredHours: range(expected.startHour, expected.endHourExclusive), ...expected},
    `${value} to ${target}`
  );
  return converted;
}

test('Dunmari reckoning follows its New Year and festival month boundaries', () => {
  const drHour = value => resolveDate('DR ' + value).startHour;
  const epoch = drHour('1558-01-23');
  assertResolution('Nayan 1', 'DN', 'year', epoch, epoch + YEAR);
  assert.equal(dateAtHour(epoch - 1, 'DN'), null);
  for (const [dunmari, dr] of [
    ['191-12-33', '1749-01-22'],
    ['192-01-01', '1749-01-23'],
    ['192-06-30', '1749-07-22'],
    ['192-07-01', '1749-07-23'],
    ['192-10-29', '1749-11-15'],
    ['192-11-01', '1749-11-16'],
    ['192-11-35', '1749-12-20'],
    ['192-12-01', '1749-12-21'],
  ]) {
    const start = drHour(dr);
    assertResolution('DN Nayan ' + dunmari, 'DN', 'day', start, start + DAY);
    const [year, month, day] = dunmari.split('-').map(Number);
    assert.deepEqual(convertDate('DR ' + dr, 'DN').first, {year, month, day, hour: 0, dynasty: 'Nayan'});
  }
  const harvestMonth = resolveDate('Nayan 192-11');
  assert.equal(harvestMonth.endHourExclusive - harvestMonth.startHour, 35 * DAY);
  assertResolution('Nayan 192-11-01 18:00', 'DN', 'hour', drHour('1749-11-16') + 18, drHour('1749-11-16') + 19);
  for (const date of ['Nayan 0', 'Nayan 192/1', 'Nayan 192-11-36', 'DN 192', 'DN Unknown 192']) {
    assert.throws(() => resolveDate(date), RangeError);
  }
});

test('CY hour zero and the DR anchor have the expected calendar dates', () => {
  assertResolution('CY 1-01-01', 'CY', 'day', 0, DAY);
  assertResolution(1, 'DR', 'year', DR_1, DR_1 + YEAR);
  assertResolution('CY 5881-01-01 00:00', 'CY', 'hour', CY_5881, CY_5881 + 1);
  assertResolution('DR 1748-03-17 00:00', 'DR', 'hour', CY_5881, CY_5881 + 1);
  assert.deepEqual(dateAtHour(0), point(1, 1, 1));
  assert.deepEqual(dateAtHour(-0), point(1, 1, 1));
  assert.deepEqual(dateAtHour(CY_5881), point(5881, 1, 1));
  assert.deepEqual(dateAtHour(CY_5881, 'DR'), point(1748, 3, 17));
  assert.deepEqual(dateAtHour(CY_5881 - 1, 'CY'), point(5880, 5, 73, 23));
  assert.deepEqual(dateAtHour(CY_5881 - 1, 'DR'), point(1748, 3, 16, 23));
  assert.deepEqual(dateAtHour(CY_5881 + DAY - 1, 'CY'), point(5881, 1, 1, 23));
  assert.deepEqual(dateAtHour(CY_5881 + DAY, 'DR'), point(1748, 3, 18));
});

test('date resolution preserves year, month, day, and hour precision', () => {
  const dr1748 = CY_5881 - DR_MARCH_17_OFFSET;
  const february = dr1748 + 31 * DAY;
  const march = february + 28 * DAY;
  assertResolution(1748, 'DR', 'year', dr1748, dr1748 + YEAR);
  assertResolution('1748', 'DR', 'year', dr1748, dr1748 + YEAR);
  assertResolution('1748-02', 'DR', 'month', february, march);
  assertResolution('1748-02-28', 'DR', 'day', march - DAY, march);
  assertResolution('1748-02-28 23:00', 'DR', 'hour', march - 1, march);
  assertResolution('1748-02-28T23:00', 'DR', 'hour', march - 1, march);
  assert.deepEqual(dateAtHour(march, 'DR'), point(1748, 3, 1));
  assertResolution('CY 5881', 'CY', 'year', CY_5881, CY_5881 + YEAR);
  assertResolution('CY 5881-01', 'CY', 'month', CY_5881, CY_5881 + CY_MONTH);
  assert.deepEqual(dateAtHour(CY_5881 + CY_MONTH), point(5881, 2, 1));
});

test('hour and day conversions use inclusive target dates within the source interval', () => {
  const lastHourOfCY5880 = point(5880, 5, 73, 23);
  assertConversion('DR 1748-03-16 23:00', 'CY', {
    status: 'ok',
    precision: 'hour',
    startHour: CY_5881 - 1,
    endHourExclusive: CY_5881,
    first: lastHourOfCY5880,
    last: lastHourOfCY5880
  });
  assertConversion('CY 5881-01-01', 'DR', {
    status: 'ok',
    precision: 'day',
    startHour: CY_5881,
    endHourExclusive: CY_5881 + DAY,
    first: point(1748, 3, 17),
    last: point(1748, 3, 17, 23)
  });
});

test('month and year conversions retain both endpoints across target boundaries', () => {
  assertConversion('1748-03', 'CY', {
    status: 'ok',
    precision: 'month',
    startHour: CY_5881 - 16 * DAY,
    endHourExclusive: CY_5881 + 15 * DAY,
    first: point(5880, 5, 58),
    last: point(5881, 1, 15, 23)
  });
  const may = CY_5881 + (15 + 30) * DAY;
  assertConversion('1748-05', 'CY', {
    status: 'ok',
    precision: 'month',
    startHour: may,
    endHourExclusive: may + 31 * DAY,
    first: point(5881, 1, 46),
    last: point(5881, 2, 3, 23)
  });
  assertConversion('CY 5881-01', 'DR', {
    status: 'ok',
    precision: 'month',
    startHour: CY_5881,
    endHourExclusive: CY_5881 + CY_MONTH,
    first: point(1748, 3, 17),
    last: point(1748, 5, 28, 23)
  });
  const dr1748 = CY_5881 - DR_MARCH_17_OFFSET;
  assertConversion(1748, 'CY', {
    status: 'ok',
    precision: 'year',
    startHour: dr1748,
    endHourExclusive: dr1748 + YEAR,
    first: point(5880, 4, 72),
    last: point(5881, 4, 71, 23)
  });
  assertConversion('CY 5881', 'DR', {
    status: 'ok',
    precision: 'year',
    startHour: CY_5881,
    endHourExclusive: CY_5881 + YEAR,
    first: point(1748, 3, 17),
    last: point(1749, 3, 16, 23)
  });
});

test('the first DR hour determines whether CY intervals are representable', () => {
  assert.equal(dateAtHour(0, 'DR'), null);
  assert.equal(dateAtHour(DR_1 - 1, 'DR'), null);
  assert.deepEqual(dateAtHour(DR_1, 'DR'), point(1, 1, 1));
  assert.deepEqual(dateAtHour(DR_1), point(4133, 4, 72));
  assertConversion('CY 4133-04-71 23:00', 'DR', {
    status: 'unavailable',
    precision: 'hour',
    startHour: DR_1 - 1,
    endHourExclusive: DR_1,
    first: null,
    last: null,
    coveredHours: null
  });
  assertConversion('CY 4133-04', 'DR', {
    status: 'partial',
    precision: 'month',
    startHour: DR_1 - 71 * DAY,
    endHourExclusive: DR_1 + 2 * DAY,
    first: null,
    last: point(1, 1, 2, 23),
    coveredHours: range(DR_1, DR_1 + 2 * DAY)
  });
  assertConversion('CY 4133-04-72', 'DR', {
    status: 'ok',
    precision: 'day',
    startHour: DR_1,
    endHourExclusive: DR_1 + DAY,
    first: point(1, 1, 1),
    last: point(1, 1, 1, 23)
  });
});

test('an early CY date retains its source calendar and hours when DR is unavailable', () => {
  const converted = assertConversion('CY 1-01-01', 'DR', {
    status: 'unavailable',
    precision: 'day',
    startHour: 0,
    endHourExclusive: DAY,
    first: null,
    last: null,
    coveredHours: null
  });
  assert.equal(converted.calendar, 'CY');
  assertConversion(converted.value, converted.calendar, {
    status: 'ok',
    precision: 'day',
    startHour: 0,
    endHourExclusive: DAY,
    first: point(1, 1, 1),
    last: point(1, 1, 1, 23)
  });
});

const finiteCalendar = new FixedYearCalendar({
  firstHour: 240,
  endHourExclusive: 10_711,
  monthLengths: [70, 71, 72, 73, 79]
});

test('a finite calendar labels its first and last surviving hours', () => {
  assert.equal(finiteCalendar.dateAtHour(239), null);
  assert.deepEqual(finiteCalendar.dateAtHour(240), point(1, 1, 1));
  assert.deepEqual(finiteCalendar.dateAtHour(8_999), point(1, 5, 79, 23));
  assert.deepEqual(finiteCalendar.dateAtHour(9_000), point(2, 1, 1));
  assert.deepEqual(finiteCalendar.dateAtHour(10_710), point(2, 2, 2, 6));
  assert.equal(finiteCalendar.dateAtHour(10_711), null);
});

test('a finite calendar projects the overlap and labels each original endpoint', () => {
  assert.deepEqual(finiteCalendar.projectRange(range(220, 240)), {
    status: 'unavailable',
    first: null,
    last: null,
    coveredHours: null
  });
  assert.deepEqual(finiteCalendar.projectRange(range(238, 242)), {
    status: 'partial',
    first: null,
    last: point(1, 1, 1, 1),
    coveredHours: range(240, 242)
  });
  assert.deepEqual(finiteCalendar.projectRange(range(1_919, 1_921)), {
    status: 'ok',
    first: point(1, 1, 70, 23),
    last: point(1, 2, 1),
    coveredHours: range(1_919, 1_921)
  });
  assert.deepEqual(finiteCalendar.projectRange(range(240, 10_711)), {
    status: 'ok',
    first: point(1, 1, 1),
    last: point(2, 2, 2, 6),
    coveredHours: range(240, 10_711)
  });
  assert.deepEqual(finiteCalendar.projectRange(range(10_709, 10_714)), {
    status: 'partial',
    first: point(2, 2, 2, 5),
    last: null,
    coveredHours: range(10_709, 10_711)
  });
  assert.deepEqual(finiteCalendar.projectRange(range(10_711, 10_714)), {
    status: 'unavailable',
    first: null,
    last: null,
    coveredHours: null
  });
  assert.deepEqual(finiteCalendar.projectRange(range(238, 10_714)), {
    status: 'partial',
    first: null,
    last: null,
    coveredHours: range(240, 10_711)
  });
});

test('a finite calendar clips its final year, month, and day at the last surviving hour', () => {
  assert.deepEqual(finiteCalendar.hourRange({...point(1, 1, 1), precision: 'year'}), range(240, 9_000));
  assert.deepEqual(finiteCalendar.hourRange({...point(2, 1, 1), precision: 'year'}), range(9_000, 10_711));
  assert.deepEqual(finiteCalendar.hourRange({...point(2, 2, 1), precision: 'month'}), range(10_680, 10_711));
  assert.deepEqual(finiteCalendar.hourRange({...point(2, 2, 2), precision: 'day'}), range(10_704, 10_711));
  assert.deepEqual(finiteCalendar.hourRange({...point(2, 2, 2, 6), precision: 'hour'}), range(10_710, 10_711));
  assert.throws(() => finiteCalendar.hourRange({...point(2, 2, 2, 7), precision: 'hour'}), RangeError);
  assert.throws(() => finiteCalendar.hourRange({...point(2, 2, 3), precision: 'day'}), RangeError);
  assert.throws(() => finiteCalendar.hourRange({...point(2, 3, 1), precision: 'month'}), RangeError);
  assert.throws(() => finiteCalendar.hourRange({...point(3, 1, 1), precision: 'year'}), RangeError);
});

test('each hour in a full year round-trips through both calendars', () => {
  const twoDigits = value => String(value).padStart(2, '0');
  for (const calendar of ['CY', 'DR']) {
    for (let cyHour = CY_5881 - 1; cyHour <= CY_5881 + YEAR; cyHour += 1) {
      const {year, month, day, hour} = dateAtHour(cyHour, calendar);
      const value = `${calendar} ${year}-${twoDigits(month)}-${twoDigits(day)} ${twoDigits(hour)}:00`;
      const resolved = resolveDate(value);
      assert.equal(resolved.startHour, cyHour, value);
      assert.equal(resolved.endHourExclusive, cyHour + 1, value);
    }
  }
});

test('large dates retain exact hours up to the maximum exclusive bound', () => {
  const max = Number.MAX_SAFE_INTEGER;
  assert.deepEqual(dateAtHour(resolveDate('10000-01-01').startHour), point(14132, 4, 72));
  assert.deepEqual(dateAtHour(max - 1), point(1_028_219_093_007, 5, 60, 6));
  assert.deepEqual(dateAtHour(max - 1, 'DR'), point(1_028_219_088_875, 3, 3, 6));
  assertResolution('CY 1028219093007-05-60 06:00', 'CY', 'hour', max - 1, max);
  assertResolution('DR 1028219088875-03-03 06:00', 'DR', 'hour', max - 1, max);
  assert.throws(() => resolveDate('CY 1028219093007-05-60 07:00'));
  assert.throws(() => resolveDate('CY 1028219093007-05-60'));
  assert.throws(() => dateAtHour(max));
});

test('invalid types, dates, hours, and calendars are rejected', () => {
  const invalidDates = [
    undefined, null, true, {}, [1748], 0, -1, 1748.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1,
    '', 'NY 1748', '0000-01-01', 'DR 1748-00-01', 'DR 1748-13-01', 'DR 1748-02-00',
    'DR 1748-02-29', 'DR 1748-04-31', 'CY 5881-06-01', 'CY 5881-01-74',
    'CY 5881-01-01 24:00', 'DR 1748-03-17 12:30', 'DR 1748-03-17 12:00:00',
    'CY 5881-01 12:00', 'DR 1748 12:00', '1748-3-17', '1748-03-17 3:00'
  ];
  for (const value of invalidDates) assert.throws(() => resolveDate(value), String(value));
  for (const value of [-1, 0.5, Infinity, NaN, '0', null, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => dateAtHour(value), String(value));
  }
  assert.throws(() => convertDate('DR 1748-02-29', 'CY'));
  assert.throws(() => convertDate(1748, 'NY'));
  assert.throws(() => dateAtHour(0, 'NY'));
});

test('DR and CY reject signed years and year zero', () => {
  for (const prefix of ['', 'DR ', 'CY ']) {
    for (const year of ['0', '0000', '+0', '-0', '+1', '-1']) {
      const value = prefix + year;
      assert.throws(() => resolveDate(value), RangeError, value);
    }
  }
});
