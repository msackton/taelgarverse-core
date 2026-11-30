import test from 'node:test';
import assert from 'node:assert/strict';
import {convertDate, dateAtHour, dateCandidatesAtHour, drMonthLengths, resolveDate} from './helpers/calendar.mjs';
import {FixedYearCalendar} from '../src/fixed-year-calendar.mjs';
import {RegnalCalendar} from '../src/regnal-calendar.mjs';

const monthStarts = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const cyAnchor = 5880 * 365 * 24;
const drHour = (year, month, day, hour = 0) =>
  cyAnchor + ((year - 1748) * 365 + monthStarts[month - 1] + day - 1 - 75) * 24 + hour;
const date = (year, month, day, hour = 0) => ({year, month, day, hour});
const regnalDate = (monarch, year, month, day, hour = 0) => ({monarch, ...date(year, month, day, hour)});
const range = (startHour, endHourExclusive) => ({startHour, endHourExclusive});
const twoDigits = number => String(number).padStart(2, '0');

function assertRegnalResolution(value, precision, ranges, uncertain = false) {
  const resolved = resolveDate(value);
  const bounds = ranges.length === 1 ? ranges[0] : range(null, null);
  assert.deepEqual(
    {
      value: resolved.value,
      calendar: resolved.calendar,
      precision: resolved.precision,
      startHour: resolved.startHour,
      endHourExclusive: resolved.endHourExclusive,
      ranges: resolved.ranges,
      uncertain: resolved.uncertain
    },
    {value, calendar: 'SR', precision, ...bounds, ranges, uncertain},
    value
  );
}

test('regnal years run from the accession anniversary and stop at succession', () => {
  const robertYearSeven = range(drHour(1719, 9, 12), drHour(1720, 3, 26));
  assertRegnalResolution('7 Robert I', 'year', [robertYearSeven]);
  assertRegnalResolution('SR 7 Robert I', 'year', [robertYearSeven]);
  assertRegnalResolution('65 Cece I', 'year', [range(drHour(1712, 12, 11), drHour(1713, 9, 12))]);
  assertRegnalResolution('SR 1 Elaine II', 'year', [range(drHour(1720, 3, 26), drHour(1721, 3, 26))]);
  assertRegnalResolution('SR 7-03 Robert I', 'month', [range(drHour(1720, 3, 1), drHour(1720, 3, 26))]);
  assertRegnalResolution('SR 7-09 Robert I', 'month', [range(drHour(1719, 9, 12), drHour(1719, 10, 1))]);

  const februarySecond = range(drHour(1720, 2, 2), drHour(1720, 2, 3));
  assertRegnalResolution('SR 7-02-02 Robert I', 'day', [februarySecond]);
  assertRegnalResolution('7-02-02 Robert I', 'day', [februarySecond]);
  const projected = convertDate('SR 7-02-02 Robert I', 'DR');
  assert.equal(projected.status, 'ok');
  assert.deepEqual(projected.first, date(1720, 2, 2));
  assert.deepEqual(projected.last, date(1720, 2, 2, 23));
  assert.deepEqual(projected.coveredHours, februarySecond);
});

test('reverse lookup follows the confirmed reign changes at midnight', () => {
  const firstCeceHour = drHour(1648, 12, 11);
  assert.equal(dateAtHour(firstCeceHour - 1, 'SR'), null);
  assert.deepEqual(dateCandidatesAtHour(firstCeceHour - 1, 'SR'), []);
  assert.deepEqual(dateAtHour(firstCeceHour, 'SR'), regnalDate('Cece I', 1, 12, 11));

  const firstRobertHour = drHour(1713, 9, 12);
  assert.deepEqual(dateAtHour(firstRobertHour - 1, 'SR'), regnalDate('Cece I', 65, 9, 11, 23));
  assert.deepEqual(dateAtHour(firstRobertHour, 'SR'), regnalDate('Robert I', 1, 9, 12));

  const firstElaineHour = drHour(1720, 3, 26);
  assert.deepEqual(dateAtHour(firstElaineHour - 1, 'SR'), regnalDate('Robert I', 7, 3, 25, 23));
  assert.deepEqual(dateAtHour(firstElaineHour, 'SR'), regnalDate('Elaine II', 1, 3, 26));
  assert.deepEqual(dateAtHour(drHour(1721, 3, 26) - 1, 'SR'), regnalDate('Elaine II', 1, 3, 25, 23));
  assert.deepEqual(dateAtHour(drHour(1721, 3, 26), 'SR'), regnalDate('Elaine II', 2, 3, 26));
});

test('dates before the supported reigns are unavailable and crossing intervals receive partial coverage', () => {
  const beforeCece = convertDate('1648-12-10', 'SR');
  assert.equal(beforeCece.status, 'unavailable');
  assert.equal(beforeCece.first, null);
  assert.equal(beforeCece.last, null);
  assert.equal(beforeCece.coveredHours, null);

  const firstMonth = convertDate('1648-12', 'SR');
  assert.equal(firstMonth.status, 'partial');
  assert.equal(firstMonth.first, null);
  assert.deepEqual(firstMonth.last, regnalDate('Cece I', 1, 12, 31, 23));
  assert.deepEqual(firstMonth.coveredHours, range(drHour(1648, 12, 11), drHour(1649, 1, 1)));
});

test('an anniversary month preserves the two disjoint parts of a confirmed regnal year', () => {
  const ranges = [
    range(drHour(1713, 9, 12), drHour(1713, 10, 1)),
    range(drHour(1714, 9, 1), drHour(1714, 9, 12))
  ];
  assertRegnalResolution('SR 1-09 Robert I', 'month', ranges);
  assertRegnalResolution('SR 1-09-11 Robert I', 'day', [range(drHour(1714, 9, 11), drHour(1714, 9, 12))]);

  const projected = convertDate('SR 1-09 Robert I', 'DR');
  assert.equal(projected.status, 'ambiguous');
  assert.equal(projected.startHour, null);
  assert.equal(projected.endHourExclusive, null);
  assert.equal(projected.coveredHours, null);
  const segmentDetails = projected.segments.map(({startHour, endHourExclusive, status, first, last, coveredHours}) =>
    ({startHour, endHourExclusive, status, first, last, coveredHours}));
  assert.deepEqual(segmentDetails, [
    {
      ...ranges[0], status: 'ok', first: date(1713, 9, 12), last: date(1713, 9, 30, 23),
      coveredHours: ranges[0]
    },
    {
      ...ranges[1], status: 'ok', first: date(1714, 9, 1), last: date(1714, 9, 11, 23),
      coveredHours: ranges[1]
    }
  ]);
});

test('each day and its boundary hours round-trip throughout each confirmed first regnal year', () => {
  const accessions = [
    ['Cece I', 1648, 12, 11],
    ['Robert I', 1713, 9, 12],
    ['Elaine II', 1720, 3, 26],
    ['Arryn III', 1745, 8, 6]
  ];
  for (const [monarch, accessionYear, accessionMonth, accessionDay] of accessions) {
    const start = drHour(accessionYear, accessionMonth, accessionDay);
    const end = drHour(accessionYear + 1, accessionMonth, accessionDay);
    for (let midnight = start; midnight < end; midnight += 24) {
      const {month, day} = dateAtHour(midnight, 'DR');
      const stamp = `SR 1-${twoDigits(month)}-${twoDigits(day)}`;
      assertRegnalResolution(`${stamp} ${monarch}`, 'day', [range(midnight, midnight + 24)]);
      for (const hour of [0, 23]) {
        const value = `${stamp}T${twoDigits(hour)}:00 ${monarch}`;
        const cyHour = midnight + hour;
        assertRegnalResolution(value, 'hour', [range(cyHour, cyHour + 1)]);
        assert.deepEqual(dateAtHour(cyHour, 'SR'), regnalDate(monarch, 1, month, day, hour), value);
      }
    }
  }
});

test('Arryn III succeeds Elaine II and starts each regnal year at midnight on August 6', () => {
  const boundaries = [
    [date(1745, 8, 5, 23), regnalDate('Elaine II', 26, 8, 5, 23)],
    [date(1745, 8, 6), regnalDate('Arryn III', 1, 8, 6)],
    [date(1746, 8, 5, 23), regnalDate('Arryn III', 1, 8, 5, 23)],
    [date(1746, 8, 6), regnalDate('Arryn III', 2, 8, 6)]
  ];
  for (const [civil, regnal] of boundaries) {
    const cyHour = drHour(civil.year, civil.month, civil.day, civil.hour);
    const hours = range(cyHour, cyHour + 1);
    const stamp = `08-${twoDigits(civil.day)}T${twoDigits(civil.hour)}:00`;
    const civilValue = `DR ${civil.year}-${stamp}`;
    const regnalValue = `SR ${regnal.year}-${stamp} ${regnal.monarch}`;
    assert.deepEqual(dateCandidatesAtHour(cyHour, 'SR'), [regnal]);
    assertRegnalResolution(regnalValue, 'hour', [hours]);
    for (const [value, target, label] of [[civilValue, 'SR', regnal], [regnalValue, 'DR', civil]]) {
      const {status, first, last, coveredHours} = convertDate(value, target);
      assert.deepEqual({status, first, last, coveredHours}, {
        status: 'ok', first: label, last: label, coveredHours: hours
      }, value);
    }
  }
});

test('Elaine II’s final year and month are clipped at Arryn III’s accession', () => {
  const accession = drHour(1745, 8, 6);
  const anniversary = drHour(1746, 8, 6);
  assertRegnalResolution('SR 26 Elaine II', 'year', [range(drHour(1745, 3, 26), accession)]);
  assertRegnalResolution('SR 26-08 Elaine II', 'month', [range(drHour(1745, 8, 1), accession)]);
  assertRegnalResolution('SR 1 Arryn III', 'year', [range(accession, anniversary)]);
  assertRegnalResolution('SR 1-08 Arryn III', 'month', [
    range(accession, drHour(1745, 9, 1)),
    range(drHour(1746, 8, 1), anniversary)
  ]);

  const {status, first, last, coveredHours} = convertDate('1745-08', 'SR');
  assert.deepEqual({status, first, last, coveredHours}, {
    status: 'ok',
    first: regnalDate('Elaine II', 26, 8, 1),
    last: regnalDate('Arryn III', 1, 8, 31, 23),
    coveredHours: range(drHour(1745, 8, 1), drHour(1745, 9, 1))
  });
});

const dr = new FixedYearCalendar({firstHour: drHour(1, 1, 1), monthLengths: drMonthLengths});
const uncertainSuccession = new RegnalCalendar(dr, [
  {monarch: 'Alden I', year: 1740, month: 3, day: 26},
  {monarch: 'Beryl I', year: 1745}
]);

test('an accession known only to the year permits competing labels until the latest possible date', () => {
  const december = range(drHour(1745, 12, 1), drHour(1746, 1, 1));
  const decemberLast = regnalDate('Beryl I', 1, 12, 31, 23);
  const projected = uncertainSuccession.projectRange(december);
  assert.equal(projected.status, 'ambiguous');
  assert.equal(projected.first, null);
  assert.deepEqual(new Set(projected.firstCandidates), new Set([
    regnalDate('Alden I', 6, 12, 1),
    regnalDate('Beryl I', 1, 12, 1)
  ]));
  assert.deepEqual(projected.last, decemberLast);
  assert.deepEqual(projected.lastCandidates, [decemberLast]);
  assert.deepEqual(projected.coveredHours, december);
  assert.equal(uncertainSuccession.dateAtHour(december.startHour), null);
  assert.deepEqual(uncertainSuccession.dateAtHour(december.endHourExclusive - 1), decemberLast);
  assert.deepEqual(new Set(uncertainSuccession.dateCandidatesAtHour(drHour(1746, 1, 1))), new Set([
    regnalDate('Beryl I', 1, 1, 1),
    regnalDate('Beryl I', 2, 1, 1)
  ]));
});

test('an accession known only to the year can produce a continuous year or disjoint days', () => {
  const firstYear = {monarch: 'Beryl I', year: 1};
  assert.deepEqual(uncertainSuccession.resolveRegnal({...firstYear, precision: 'year'}), {
    ranges: [range(drHour(1745, 1, 1), drHour(1746, 12, 31))],
    uncertain: true
  });
  assert.deepEqual(uncertainSuccession.resolveRegnal({...firstYear, precision: 'day', month: 1, day: 1}), {
    ranges: [
      range(drHour(1745, 1, 1), drHour(1745, 1, 2)),
      range(drHour(1746, 1, 1), drHour(1746, 1, 2))
    ],
    uncertain: true
  });
  assert.deepEqual(uncertainSuccession.resolveRegnal({...firstYear, precision: 'day', month: 12, day: 31}), {
    ranges: [range(drHour(1745, 12, 31), drHour(1746, 1, 1))],
    uncertain: false
  });
});

test('CY 5881 and DR 1748 meet during Arryn III’s third regnal year', () => {
  const cyHour = cyAnchor + 14;
  assert.deepEqual(dateCandidatesAtHour(cyHour, 'CY'), [date(5881, 1, 1, 14)]);
  assert.deepEqual(dateCandidatesAtHour(cyHour, 'DR'), [date(1748, 3, 17, 14)]);
  assert.deepEqual(dateAtHour(cyHour), date(5881, 1, 1, 14));
  assert.equal(resolveDate('1748-03-17 14:00').startHour, cyHour);
  assert.equal(resolveDate('CY 5881-01-01 14:00').startHour, cyHour);

  const arrynAnchor = regnalDate('Arryn III', 3, 3, 17, 14);
  assert.deepEqual(dateAtHour(cyHour, 'SR'), arrynAnchor);
  assert.deepEqual(dateCandidatesAtHour(cyHour, 'SR'), [arrynAnchor]);
  const fromCY = convertDate('CY 5881-01-01 14:00', 'SR');
  assert.equal(fromCY.status, 'ok');
  assert.deepEqual(fromCY.first, arrynAnchor);
  const anchorInSR = 'SR 3-03-17 14:00 Arryn III';
  assertRegnalResolution(anchorInSR, 'hour', [range(cyHour, cyHour + 1)]);
  const fromSR = convertDate(anchorInSR, 'CY');
  assert.equal(fromSR.status, 'ok');
  assert.deepEqual(fromSR.first, date(5881, 1, 1, 14));
  assertRegnalResolution('SR 4-03-17 14:00 Arryn III', 'hour', [
    range(drHour(1749, 3, 17, 14), drHour(1749, 3, 17, 15))
  ]);
  assert.deepEqual(dateAtHour(drHour(1748, 12, 31, 23), 'SR'), regnalDate('Arryn III', 4, 12, 31, 23));
  assert.deepEqual(dateAtHour(drHour(1800, 12, 31), 'SR'), regnalDate('Arryn III', 56, 12, 31));
  assert.equal(resolveDate('1748').calendar, 'DR');
});

test('invalid regnal dates cannot select a monarch or reach beyond the possible reign', () => {
  for (const value of [
    'SR 1', 'SR 0 Cece I', 'SR -1 Cece I', 'SR 1 Robert V', 'SR 1-13 Arryn III',
    'DR 7 Robert I', 'CY 7 Robert I', 'SR 1-02-29 Elaine II', 'SR 1-03-26 24:00 Elaine II',
    'SR 1-03-26 00:30 Elaine II', 'SR 1-03 18:00 Elaine II', 'SR 9007199254740992 Arryn III',
    'SR 66 Cece I', 'SR 8 Robert I', 'SR 7-03-26 Robert I', 'SR 26-08-06 Elaine II',
    'SR 26-09 Elaine II', 'SR 27 Elaine II'
  ]) {
    assert.throws(() => resolveDate(value), RangeError, value);
  }
});

test('regnal dates and coverage stop at the civil calendar end', () => {
  const civilCalendar = new FixedYearCalendar({
    firstHour: 10,
    endHourExclusive: 64,
    monthLengths: [365]
  });
  const regnalCalendar = new RegnalCalendar(civilCalendar, [{monarch: 'Alden I', year: 1}]);

  assert.deepEqual(regnalCalendar.resolveRegnal({monarch: 'Alden I', year: 1, precision: 'year'}), {
    ranges: [range(10, 64)],
    uncertain: true
  });
  assert.equal(regnalCalendar.projectRange(range(57, 58)).status, 'ambiguous');
  assert.deepEqual(regnalCalendar.resolveRegnal({monarch: 'Alden I', year: 1, month: 1, day: 3, precision: 'day'}), {
    ranges: [range(58, 64)],
    uncertain: false
  });
  assert.deepEqual(regnalCalendar.dateAtHour(63), regnalDate('Alden I', 1, 1, 3, 5));
  assert.deepEqual(regnalCalendar.projectRange(range(58, 70)), {
    status: 'partial',
    first: regnalDate('Alden I', 1, 1, 3),
    last: null,
    coveredHours: range(58, 64)
  });
  assert.deepEqual(regnalCalendar.projectRange(range(64, 70)), {
    status: 'unavailable', first: null, last: null, coveredHours: null
  });
});

test('a year-long civil month covers one continuous regnal year', () => {
  const civilCalendar = new FixedYearCalendar({firstHour: 10, monthLengths: [365]});
  const regnalCalendar = new RegnalCalendar(civilCalendar, [{monarch: 'Alden I', year: 1, month: 1, day: 2}]);

  assert.deepEqual(regnalCalendar.resolveRegnal({monarch: 'Alden I', year: 1, month: 1, precision: 'month'}), {
    ranges: [range(34, 34 + 365 * 24)],
    uncertain: false
  });
});
