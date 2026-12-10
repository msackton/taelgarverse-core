import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalendarBackend, readVaultCalendar} from '../src/calendar-engine.mjs';

const day = 24;
const range = (startHour, endHourExclusive) => ({startHour, endHourExclusive});
const anchor = (calendar, targetDate, date = '1-01-01') => ({
  type: 'fixed', monthLengths: [365], anchor: {date, equals: {calendar, date: targetDate}}
});
const regnal = (civilCalendar, reigns) => ({type: 'regnal', civilCalendar, reigns});
const initialData = {
  clock: 'AX',
  defaultCalendar: 'DX',
  calendars: {
    DX: {...anchor('AX', '1/4', '1-01-02'), monthLengths: [3, 2, 360]},
    AX: {type: 'fixed', monthLengths: [100, 90, 90, 85]}
  }
};

test('vault definitions can add fixed and regnal calendars with their own rulers and coverage', async () => {
  let text = JSON.stringify(initialData);
  const readText = async path => {
    assert.equal(path, '_tools/Config/Calendar Definitions.json');
    return text;
  };
  const {backend: original} = await readVaultCalendar(readText);
  assert.deepEqual(original.dateAtHour(0), {year: 1, month: 1, day: 1, hour: 0});
  assert.deepEqual(original.resolveDate(1), {
    value: 1, calendar: 'DX', precision: 'year', ...range(2 * day, 367 * day)
  });
  assert.equal(original.resolveDate('AX 1-01-100').startHour, 99 * day);

  const sharedName = '岚女王';
  const successor = 'İdil of Çam';
  const endHourExclusive = 8 * day;
  const edited = JSON.parse(text);
  Object.assign(edited.calendars, {
    RY: regnal('DX', [
      {monarch: sharedName, start: '1-01-02'},
      {monarch: successor, start: '1-02'}
    ]),
    TY: regnal('BX', [{monarch: sharedName, start: '1-01-04'}]),
    BX: {...anchor('DX', '1-01-01', '1-01-02'), monthLengths: [5, 360], lastDate: '1/7'}
  });
  text = JSON.stringify(edited);
  const {backend} = await readVaultCalendar(readText);

  assert.throws(() => original.resolveDate('BX 1'), /Unknown calendar: BX/);
  assert.equal(backend.resolveDate('BX 1-01-01').startHour, day);
  assert.equal(backend.resolveDate('RY 1 ' + sharedName).startHour, 3 * day);
  assert.deepEqual(backend.resolveDate('TY 1 ' + sharedName).ranges, [range(4 * day, endHourExclusive)]);
  assert.equal(backend.resolveDate('1 ' + successor).calendar, 'RY');
  assert.throws(() => backend.resolveDate('1 ' + sharedName), /calendar prefix.*RY, TY/);

  const ambiguous = backend.convertDate('TY 1-01-05 ' + sharedName, 'RY');
  assert.equal(ambiguous.status, 'ambiguous');
  assert.deepEqual(ambiguous.firstCandidates, [sharedName, successor].map(monarch => ({
    monarch, year: 1, month: 2, day: 1, hour: 0
  })));
  assert.deepEqual(ambiguous.coveredHours, range(5 * day, 6 * day));

  const partial = backend.convertDate(1, 'TY');
  assert.equal(partial.status, 'partial');
  assert.deepEqual(partial.coveredHours, range(4 * day, endHourExclusive));
  assert.equal(backend.dateAtHour(endHourExclusive, 'TY'), null);
});

test('a year-only first accession gives a possible ruler before coverage is certain', () => {
  const backend = createCalendarBackend({...initialData, calendars: {
    ...initialData.calendars, RX: regnal('AX', [{monarch: 'Mira', start: '2'}])
  }});
  const firstDay = backend.convertDate('AX 2-01-01', 'RX');
  assert.equal(firstDay.status, 'ambiguous');
  assert.equal(backend.dateAtHour(firstDay.startHour, 'RX'), null);
  assert.equal(firstDay.first, null);
  assert.deepEqual(firstDay.firstCandidates, [{year: 1, month: 1, day: 1, hour: 0, monarch: 'Mira'}]);
  assert.equal(backend.convertDate('AX 2-04-85', 'RX').first.monarch, 'Mira');
});

test('fixed calendars accept both date forms and regnal dates use civil months and days', () => {
  const backend = createCalendarBackend({...initialData, calendars: {
    ...initialData.calendars, RX: regnal('AX', [
      {monarch: 'Mira', start: '2/101'},
      {monarch: 'Brand', start: '3-03'}
    ])
  }});
  const {startHour, endHourExclusive} = backend.resolveDate('AX 2-02-66 16:00');
  assert.deepEqual(backend.resolveDate('AX 2/166 16:00'), {
    value: 'AX 2/166 16:00', calendar: 'AX', precision: 'hour', startHour, endHourExclusive
  });
  assert.deepEqual(backend.resolveDate('RX 1-02-66 16:00 Mira').ranges, [range(startHour, endHourExclusive)]);
  assert.equal(backend.resolveDate('RX 2 Mira').startHour, backend.resolveDate('AX 3/101').startHour);
  for (const date of ['RX 1/66 16:00 Mira', '1/1 Brand']) {
    assert.throws(() => backend.resolveDate(date), /Regnal dates use the month and day/);
  }
  for (const date of ['AX 2/0', 'AX 2/366']) {
    assert.throws(() => backend.resolveDate(date), RangeError);
  }
});

test('standalone dates are part of the year and keep their civil ordinal in regnal conversions', () => {
  const backend = createCalendarBackend({...initialData, calendars: {
    ...initialData.calendars,
    EX: {...anchor('AX', '1/1', '1/1'), monthLengths: [181, 181], daysOutsideMonths: [1, 183, 365]},
    RX: regnal('EX', [{monarch: 'Mira', start: '1/10'}]),
    RY: regnal('EX', [{monarch: 'Brand', start: '1-01'}])
  }});
  assert.deepEqual(backend.dateAtHour(0, 'EX'), {year: 1, dayOfYear: 1, hour: 0});
  assert.equal(backend.resolveDate('EX 1').endHourExclusive, 365 * day);
  assert.equal(backend.resolveDate('EX 1-01').endHourExclusive, backend.resolveDate('EX 1/183').startHour);
  assert.equal(backend.resolveDate('EX 1-02-01').startHour, backend.resolveDate('EX 1/184').startHour);
  const holiday = backend.convertDate('EX 2/183', 'RX');
  assert.deepEqual(holiday.first, {year: 2, civilDayOfYear: 183, hour: 0, monarch: 'Mira'});
  assert.equal(backend.convertDate('EX 1-01-181', 'RX').first.day, 181);
  const afterAccession = backend.convertDate('EX 1/183', 'RY');
  assert.equal(afterAccession.status, 'ok');
  assert.deepEqual(afterAccession.first, {year: 1, civilDayOfYear: 183, hour: 0, monarch: 'Brand'});
});

test('the registry rejects bad dependencies, lifetimes and reigns', () => {
  const reign = {monarch: '岚女王', start: '1-01-01'};
  const invalidDefinitions = [
    [{DX: anchor('MISSING', '1-01-01')}, /Calendar DX.*unknown calendar "MISSING"/],
    [{DX: anchor('RY', '1-01-01'), RY: regnal('AX', [reign])}, /Calendar DX.*reference a fixed calendar/],
    [{DX: anchor('BX', '1-01-01'), BX: anchor('DX', '1-01-01')}, /dependency cycle \(DX -> BX -> DX\)/],
    [{BX: {...anchor('AX', '1/3', '1/2'), lastDate: '1/1'}}, /Calendar BX.*anchor.date.*after the end/],
    [{BX: {...anchor('AX', '1-01-02'), monthLengths: [364]}}, /Calendar BX.*365-day year/],
    [{BX: {...anchor('AX', '1/2'), monthLengths: [364], daysOutsideMonths: [2]}}, /month boundaries/],
    [{AX: {...initialData.calendars.AX, daysOutsideWeek: [1, 1]}}, /unique day-of-year/],
    [{AX: {...initialData.calendars.AX, dayLabels: {'1': 'Day one'}}}, /label must name a day outside/],
    [{AX: {...initialData.calendars.AX, daysOutsideWeek: [1], weekdays: ['A'],
      weekdayAnchor: {date: '1/1', weekday: 'A'}}}, /must have a weekday/],
    [{RY: regnal('AX', [reign, {...reign, start: '2-01-01'}])}, /Calendar RY.*Duplicate monarch/],
    [{RY: regnal('AX', [{...reign, start: '1-01'}, {monarch: 'Mira', start: '1-01-02'}])},
      /Calendar RY.*chronological and disjoint/]
  ];
  for (const [calendars, expected] of invalidDefinitions) {
    const data = {...initialData, calendars: {...initialData.calendars, ...calendars}};
    assert.throws(() => createCalendarBackend(data), expected);
  }
});

test('dynasties start on New Year, reset the year count and keep the same months at succession', () => {
  const dynasty = (name, date) => ({name, yearOne: {calendar: 'AX', date}});
  const dynastic = {
    type: 'dynastic', monthLengths: [200, 165],
    dynasties: [dynasty('First House', '1/10'), dynasty('SECOND HOUSE', '3/10')],
  };
  const compile = definition => createCalendarBackend({...initialData, calendars: {
    ...initialData.calendars, DN: definition,
  }});
  const backend = compile(dynastic);
  const transition = backend.resolveDate('AX 3/10').startHour;
  const lastYear = backend.resolveDate('First House 2');
  assert.deepEqual(range(lastYear.startHour, lastYear.endHourExclusive), range(transition - 365 * day, transition));
  assert.equal(backend.resolveDate('SECOND HOUSE 1').startHour, transition);
  assert.deepEqual(backend.dateAtHour(transition - 1, 'DN'),
    {year: 2, month: 2, day: 165, hour: 23, dynasty: 'First House'});
  assert.deepEqual(backend.dateAtHour(transition, 'DN'),
    {year: 1, month: 1, day: 1, hour: 0, dynasty: 'SECOND HOUSE'});
  assert.throws(() => backend.resolveDate('DN First House 3'), /after the end of the dynasty/);
  assert.throws(() => compile({...dynastic, dynasties: [dynastic.dynasties[0], dynasty('Other', '3/11')]}),
    /must start on the first day of a dynastic year/);
  assert.throws(() => compile({...dynastic, dynasties: [...dynastic.dynasties].reverse()}),
    /chronological order/);
  assert.throws(() => compile({...dynastic, dynasties: [dynastic.dynasties[0], dynasty('First House', '3/10')]}),
    /Duplicate dynasty/);
});
