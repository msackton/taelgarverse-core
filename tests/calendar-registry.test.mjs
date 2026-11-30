import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalendarBackend, readVaultCalendar} from '../src/calendar-engine.mjs';

const day = 24;
const range = (startHour, endHourExclusive) => ({startHour, endHourExclusive});
const anchor = (equals, date = '1-01-01') => ({type: 'fixed', monthLengths: [365], anchor: {date, equals}});
const regnal = (civilCalendar, reigns) => ({type: 'regnal', civilCalendar, reigns});
const initialData = {
  clock: 'AX',
  defaultCalendar: 'DX',
  calendars: {
    DX: {...anchor('AX 1-01-04', '1-01-02'), monthLengths: [3, 2, 360]},
    AX: {type: 'fixed', firstHour: 0, monthLengths: [100, 90, 90, 85]}
  }
};

test('vault definitions can add fixed and regnal calendars with their own rulers and coverage', async () => {
  let text = JSON.stringify(initialData);
  const readText = async path => {
    assert.equal(path, 'Background/Calendar Definitions.json');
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
  const endHourExclusive = 7 * day + 12;
  const edited = JSON.parse(text);
  Object.assign(edited.calendars, {
    RY: regnal('DX', [
      {monarch: sharedName, start: '1-01-02'},
      {monarch: successor, start: '1-02'}
    ]),
    TY: regnal('BX', [{monarch: sharedName, start: '1-01-04'}]),
    BX: {...anchor('DX 1-01-01', '1-01-02'), monthLengths: [5, 360], endHourExclusive}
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

test('the registry rejects bad dependencies, lifetimes and reigns', () => {
  const reign = {monarch: '岚女王', start: '1-01-01'};
  const invalidDefinitions = [
    [{DX: anchor('MISSING 1-01-01')}, /Calendar DX.*unknown calendar "MISSING"/],
    [{DX: anchor('RY 1-01-01'), RY: regnal('AX', [reign])}, /Calendar DX.*reference a fixed calendar/],
    [{DX: anchor('BX 1-01-01'), BX: anchor('DX 1-01-01')}, /dependency cycle \(DX -> BX -> DX\)/],
    [{BX: {...anchor('AX 1-01-02'), endHourExclusive: day}}, /Calendar BX.*calendar lifetime/],
    [{BX: {...anchor('AX 1-01-02'), monthLengths: [364]}}, /Calendar BX.*365-day year/],
    [{RY: regnal('AX', [reign, {...reign, start: '2-01-01'}])}, /Calendar RY.*Duplicate monarch/],
    [{RY: regnal('AX', [{...reign, start: '1-01'}, {monarch: 'Mira', start: '1-01-02'}])},
      /Calendar RY.*chronological and disjoint/]
  ];
  for (const [calendars, expected] of invalidDefinitions) {
    const data = {...initialData, calendars: {...initialData.calendars, ...calendars}};
    assert.throws(() => createCalendarBackend(data), expected);
  }
});
