import test from 'node:test';
import assert from 'node:assert/strict';
import {createCampaignCalendar} from '../src/campaign-calendar.mjs';
import {createCalendarBackend} from '../src/calendar-engine.mjs';
import {createLunarCalendar} from '../src/lunar.mjs';
import {backend,data} from './helpers/calendar.mjs';

const calendar=createCampaignCalendar(backend,data);
const lunar=createLunarCalendar(backend,data,calendar);
const day=date=>calendar.parseDate(date).start;
const startDay=day('1748-07-01');
const start=startDay+16/24;
const peak=day('1748-07-03');
const rebirth='Festival of Rebirth';
const scepter='Scepter ritual';
const aprilWindows=()=>lunar.windows(day('1748-04-01'),day('1748-05-01'));

test('the full window anchor yields a peak that repeats every 708 hours in both directions',()=>{
  assert.equal(lunar.anchorLabel,'1748-07-01 at 16:00');
  assert.equal(lunar.cycleDays,29.5);
  for(const n of [-10000,-100,-6,-1,0,1,6,100,10000]) {
    const startHour=startDay*24+16+n*708;
    const [fullWindow,newWindow]=lunar.windows(startHour/24,(startHour+384)/24);
    assert.equal(fullWindow.start.instant,startHour/24);
    assert.equal(newWindow.start.instant,(startHour+354)/24);
    const full=lunar.phase(fullWindow.crossing.instant);
    const fresh=lunar.phase(newWindow.crossing.instant);
    assert.equal(full.phase,0.5);
    assert.equal(full.name,'Full moon');
    assert.equal(full.illumination,1);
    assert.equal(fresh.phase,0);
    assert.equal(fresh.name,'New moon');
    assert.equal(fresh.illumination,0);
  }
});

test('the Tokra full moon is visible on the night of July 2 and the next peak is August 1',()=>{
  const july=lunar.windows(startDay,day('1748-07-05'))[0];
  assert.equal(lunar.dateTime(july.start),'1748-07-01 16:00');
  assert.equal(lunar.dateTime(july.crossing),'1748-07-03 00:00');
  assert.equal(lunar.phase(day('1748-07-02')+23/24).kind,'full');
  assert.equal(lunar.phase(day('1748-07-03')+5/24).kind,'full');
  const august=lunar.windows(day('1748-08-01'),day('1748-08-02'))[0];
  assert.equal(lunar.dateTime(august.start),'1748-07-31 04:00');
  assert.equal(lunar.dateTime(august.crossing),'1748-08-01 12:00');
  assert.equal(lunar.crossings(day('1748-01-01'),day('1749-01-01')).filter(c=>c.kind==='full').length,13);
});

test('principal phases retain exact fractional crossing times and half-open lookup',()=>{
  const phases=lunar.crossings(day('1748-04-01'),day('1748-05-01'));
  assert.deepEqual(phases.map(c=>[c.kind,lunar.dateTime(c)]),[
    ['full','1748-04-05 12:00'],['last-quarter','1748-04-12 21:00'],['new','1748-04-20 06:00'],['first-quarter','1748-04-27 15:00'],
  ]);
  const july=lunar.crossings(peak,peak+1);
  assert.deepEqual(lunar.crossings(peak-1,peak),[]);
  assert.deepEqual(july.map(c=>[c.kind,c.time]),[['full','00:00']]);
  assert.ok(!lunar.crossings(peak+0.000001,peak+29.5).some(c=>c.kind==='full'));
  assert.equal(lunar.crossings(peak+29.5,peak+30.5)[0].kind,'full');
  const march=lunar.crossings(day('1748-03-01'),day('1748-04-01'));
  assert.equal(lunar.dateTime(march.find(c=>c.kind==='full')),'1748-03-07 00:00');
  assert.equal(lunar.dateTime(march.find(c=>c.kind==='new')),'1748-03-21 18:00');
});

test('64-hour full and dark windows are centered and half open',()=>{
  const [full,fresh]=aprilWindows();
  assert.deepEqual([full,fresh].map(window=>[
    window.kind,lunar.dateTime(window.start),lunar.dateTime(window.endExclusive)
  ]),[
    ['full','1748-04-04 04:00','1748-04-06 20:00'],
    ['new','1748-04-18 22:00','1748-04-21 14:00'],
  ]);
  const oneSecond=1/(24*3600);
  for(const [window,before,after,illumination] of [
    [full,'waxing-gibbous','waning-gibbous',1],
    [fresh,'waning-crescent','waxing-crescent',0],
  ]) {
    const {start,endExclusive,crossing,kind}=window;
    assert.ok(Math.abs((crossing.instant-start.instant)*24-32)<1e-8);
    assert.ok(Math.abs((endExclusive.instant-crossing.instant)*24-32)<1e-8);
    const preceding=lunar.phase(start.instant-oneSecond);
    const following=lunar.phase(endExclusive.instant);
    assert.equal(preceding.kind,before);
    assert.ok(preceding.illumination>0 && preceding.illumination<1);
    assert.equal(following.kind,after);
    assert.ok(following.illumination>0 && following.illumination<1);
    for(const instant of [start.instant,crossing.instant,endExclusive.instant-oneSecond]) {
      const current=lunar.phase(instant);
      assert.equal(current.kind,kind);
      assert.equal(current.illumination,illumination);
    }
    assert.deepEqual(lunar.windows(start.instant-1,start.instant),[]);
    assert.deepEqual(lunar.windows(endExclusive.instant,endExclusive.instant+1),[]);
    assert.deepEqual(lunar.windows(start.instant,start.instant),[]);
    assert.deepEqual(lunar.windows(start.instant,start.instant+oneSecond),[window]);
    assert.deepEqual(lunar.windows(endExclusive.instant-oneSecond,endExclusive.instant),[window]);
  }
  assert.equal((fresh.start.instant-full.start.instant)*24,354);
});

test('the equinox reference clock gives the first moonrise in each full or dark window',()=>{
  const [full,fresh]=aprilWindows();
  const rise=lunar.firstMoonrise(full);
  assert.equal(lunar.dateTime(rise),'1748-04-04 17:22');
  assert.equal(lunar.dateTime(lunar.firstMoonrise(fresh)),'1748-04-19 05:09');
  const autumn=lunar.windows(day('1748-09-26'),day('1748-09-30')).find(window=>window.kind==='full');
  assert.equal(lunar.dateTime(lunar.firstMoonrise(autumn)),'1748-09-28 17:22');
  const july=lunar.windows(startDay,startDay+4)[0];
  assert.equal(lunar.dateTime(lunar.firstMoonrise(july)),'1748-07-01 16:57');

  const sharedDaysBetweenRises=1/(1-24/708);
  for(const window of [full,fresh,autumn,july]) {
    const {instant}=lunar.firstMoonrise(window);
    assert.equal(lunar.phase(instant).kind,window.kind);
    assert.ok(instant>=window.start.instant);
    assert.ok(instant-sharedDaysBetweenRises<window.start.instant);
  }
  const localRise=lunar.firstMoonrise(full,8);
  assert.equal(lunar.dateTime(localRise),'1748-04-04 17:05');
  assert.ok(localRise.instant<rise.instant);
  assert.equal(lunar.phase(localRise.instant).kind,'full');
});

test('night visibility matches the calibrated late rise, full night, and early set',()=>{
  const examples=[
    ['1748-04-09','21:35','10:00','waning-gibbous',215,720],
    ['1748-07-02','17:47','06:13','full',0,720],
    ['1749-08-06','06:51','19:16','waxing-crescent',0,76],
  ];
  for(const [date,rise,set,kind,startMinute,endMinute] of examples) {
    const {aboveHorizon,visible,sunset,sunrise}=lunar.nightVisibility(day(date));
    assert.equal(sunset.time,'18:00');
    assert.equal(sunrise.day,sunset.day+1);
    assert.equal(sunrise.time,'06:00');
    assert.deepEqual(aboveHorizon.map(pass=>[pass.rise.time,pass.set.time]),[[rise,set]]);
    assert.deepEqual(visible.map(span=>[span.kind,span.start.minutesAfterSunset,span.endExclusive.minutesAfterSunset]),
      [[kind,startMinute,endMinute]]);
  }
});

test('night visibility splits visible phases and leaves a dark Moon out of visible spans',()=>{
  const beforeFull=lunar.nightVisibility(day('1748-04-03'));
  assert.equal(beforeFull.rises[0].kind,'waxing-gibbous');
  assert.equal(lunar.dateTime(beforeFull.visible.find(({kind})=>kind==='full').start),'1748-04-04 04:00');
  const april=lunar.nightVisibility(day('1748-04-06'));
  assert.deepEqual(april.visible.map(span=>[span.kind,lunar.dateTime(span.start),lunar.dateTime(span.endExclusive)]),[
    ['full','1748-04-06 19:03','1748-04-06 20:00'],
    ['waning-gibbous','1748-04-06 20:00','1748-04-07 06:00'],
  ]);
  const dark=lunar.nightVisibility(day('1749-08-05'));
  assert.equal(dark.aboveHorizon.length,1);
  assert.deepEqual(dark.visible,[]);
  assert.deepEqual(dark.rises.map(rise=>[rise.kind,rise.time]),[['new','06:00']]);
  const crescent=lunar.nightVisibility(day('1749-08-06'));
  assert.deepEqual(crescent.rises.map(rise=>[rise.kind,rise.time]),[['new','06:51']]);
  assert.equal(crescent.visible[0].kind,'waxing-crescent');
  const belowHorizon=lunar.nightVisibility(day('1749-08-04'));
  assert.deepEqual(belowHorizon.aboveHorizon,[]);
  assert.deepEqual(belowHorizon.visible,[]);
  assert.throws(()=>lunar.nightVisibility(peak+0.5),/whole civil day/);
});

test('new-Moon nights number wholly moonless evenings overlapping a dark phase',()=>{
  const evening=day('1747-09-24');
  assert.equal(lunar.nightVisibility(evening-1).newMoonNight,null);
  const first=lunar.nightVisibility(evening);
  assert.equal(first.firstNewMoonNight,true);
  assert.equal(lunar.dateTime(first.aboveHorizon[0].rise),'1747-09-25 05:35');
  assert.deepEqual([0,1,2,3].map(offset=>lunar.nightVisibility(evening+offset).newMoonNight),[1,2,3,null]);
  assert.equal(lunar.nightVisibility(evening+1).firstNewMoonNight,false);

  const moon={...data.moon,periodHours:61,fullWindowHours:29,newWindowHours:29};
  const shortCycle=createLunarCalendar(backend,{...data,moon},calendar);
  const opening=day('1747-01-05');
  assert.ok(shortCycle.nightVisibility(opening-1).visible.length);
  assert.equal(shortCycle.nightVisibility(opening-1).firstNewMoonNight,false);
  assert.equal(shortCycle.nightVisibility(opening).firstNewMoonNight,true);
});

test('full rises are numbered within their phase, including rises before sunset',()=>{
  const dates=['1748-04-04','1748-04-05','1748-04-06','1748-05-03'];
  assert.deepEqual(dates.map(date=>lunar.nightVisibility(day(date)).rises[0].fullMoonriseNumber),[1,2,3,1]);
});

test('the December scepter vigil fits the extended ritual window from dawn to dawn',()=>{
  const dawn=day('1748-12-24')+0.25;
  const nextDawn=dawn+1;
  const [ritual]=lunar.ritualWindows(scepter,dawn,nextDawn);
  const [full]=lunar.windows(day('1748-12-25'),day('1748-12-29'));
  assert.equal(ritual.kind,'full');
  assert.equal(lunar.dateTime(ritual.start),'1748-12-24 00:00');
  assert.equal(lunar.dateTime(ritual.endExclusive),'1748-12-30 00:00');
  assert.equal(lunar.dateTime(full.start),'1748-12-25 16:00');
  assert.equal(lunar.dateTime(full.endExclusive),'1748-12-28 08:00');
  assert.deepEqual(ritual.crossing,full.crossing);
  assert.ok(ritual.start.instant<=dawn && nextDawn<ritual.endExclusive.instant);
  assert.deepEqual(lunar.windows(dawn,nextDawn),[]);
  assert.equal(lunar.phase(dawn).kind,'waxing-gibbous');
  assert.equal(lunar.phase(nextDawn).kind,'waxing-gibbous');
  assert.deepEqual(lunar.firstMoonrise(ritual),lunar.firstMoonrise(full));
  assert.deepEqual(lunar.ritualWindows(scepter,ritual.start.instant-1,ritual.start.instant),[]);
  assert.deepEqual(lunar.ritualWindows(scepter,ritual.endExclusive.instant,ritual.endExclusive.instant+1),[]);
  assert.deepEqual(lunar.ritualWindows(scepter,ritual.start.instant,ritual.start.instant+1),[ritual]);
  assert.deepEqual(lunar.ritualWindows(scepter,ritual.endExclusive.instant-1,ritual.endExclusive.instant),[ritual]);
});

test('daily icons sample noon independently of the exact crossings',()=>{
  assert.equal(lunar.dailySampleTime,'12:00');
  const firstDay=lunar.day(startDay+1);
  assert.equal(firstDay.instant,startDay+1.5);
  assert.equal(firstDay.name,'Full moon');
  assert.equal(firstDay.illumination,1);
  assert.deepEqual(firstDay.crossings,[]);
  assert.equal(lunar.day(startDay+2).crossings[0].time,'00:00');
  assert.equal(lunar.day(startDay+2).kind,'full');
  assert.equal(lunar.day(startDay+3).kind,'waning-gibbous');
  assert.equal(lunar.phase(peak+7.375).name,'Last quarter');
  assert.equal(lunar.phase(peak-7.375).name,'First quarter');
  assert.ok(Math.abs(lunar.phase(peak+7.375).illumination-0.5)<1e-12);
  assert.equal(day('1748-03-01')-day('1748-02-28'),1);
  assert.equal(lunar.phase(day('1748-03-01')).phase,lunar.phase(day('1748-02-28')+1).phase);
});

test('window widths and sample time come from the vault definition',()=>{
  const moon={...data.moon,fullWindowHours:65,newWindowHours:63,dailySampleHour:5};
  const updated=createLunarCalendar(backend,{...data,moon},calendar);
  const [full,fresh]=updated.windows(start,day('1748-07-29'));
  assert.equal(updated.dateTime(full.start),'1748-07-01 16:00');
  assert.equal(updated.dateTime(full.crossing),'1748-07-03 00:30');
  assert.equal(updated.dateTime(full.endExclusive),'1748-07-04 09:00');
  assert.equal(updated.dateTime(fresh.start),'1748-07-16 11:00');
  assert.equal(updated.dateTime(fresh.crossing),'1748-07-17 18:30');
  assert.equal(updated.dateTime(fresh.endExclusive),'1748-07-19 02:00');
  assert.equal(updated.day(startDay).instant,startDay+5/24);
});

test('a known opposition can calibrate both full and dark windows',()=>{
  const {fullWindowStart,...settings}=data.moon;
  const moon={...settings,fullMoon:'DR 1748-07-03 00:00'};
  const calibrated=createLunarCalendar(backend,{...data,moon},calendar);
  assert.deepEqual(calibrated.windows(start,start+30),lunar.windows(start,start+30));
});

test('invalid lunar inputs and competing anchors are rejected',()=>{
  for(const bad of [NaN,Infinity,-Infinity,'1748-04-06'])assert.throws(()=>lunar.phase(bad),/finite day/);
  assert.throws(()=>lunar.day(startDay+0.5),/integer day/);
  assert.throws(()=>lunar.crossings(start,start-1),/end precedes/);
  assert.throws(()=>lunar.windows(start,start-1),/end precedes/);
  assert.throws(()=>lunar.firstMoonrise(aprilWindows()[0],Infinity),/finite number/);
  const create=fields=>createLunarCalendar(backend,{...data,moon:{...data.moon,...fields}},calendar);
  assert.throws(()=>create({fullMoon:'DR 1748-07-03 00:00'}),/exactly one/);
  assert.throws(()=>create({fullWindowStart:'DR 1748-07-01'}),/single hour/);
  assert.throws(()=>create({fullWindowHours:0}),/full moon window/);
  assert.throws(()=>create({newWindowHours:undefined}),/new moon window/);
  assert.throws(()=>create({newWindowHours:354}),/new moon window/);
});

test('the annual Rebirth lookup reproduces Karawa in 1748 and gives the following spring',()=>{
  const examples=[
    [1748,'1748-04-05 12:00','1748-04-05 18:00','1748-04-06'],
    [1749,'1749-03-25 12:00','1749-03-25 18:00','1749-03-26'],
    [1752,'1752-03-22 00:00','1752-03-21 18:00','1752-03-22'],
  ];
  for(const [year,crossing,vigil,feast] of examples) {
    const observance=lunar.observanceInYear(rebirth,year);
    assert.equal(lunar.dateTime(observance.window.crossing),crossing);
    assert.equal(lunar.dateTime(observance.vigil),vigil);
    assert.equal(calendar.dateString(observance.feastDay),feast);
  }
  const result=lunar.observanceInYear(rebirth,1752);
  const equinox=day('1752-03-21');
  assert.ok(result.window.start.instant<equinox && result.window.crossing.instant>equinox);
  assert.throws(()=>lunar.observanceInYear(rebirth,1748.5),/positive integer/);
});

test('the annual date uses the configured reckoning',()=>{
  const rule={...data.lunarObservances[rebirth],afterAnnualDate:{calendar:'CY',month:1,day:5}};
  const alternate={...data,lunarObservances:{alternate:rule}};
  const local=createLunarCalendar(createCalendarBackend(alternate),alternate,calendar);
  assert.deepEqual(local.observanceInYear('alternate',5881),lunar.observanceInYear(rebirth,1748));
});

test('the midpoint must be strictly between the bounds and the vigil uses the local clock',()=>{
  const [full]=aprilWindows();
  const {instant:midpoint}=full.crossing;
  const after=day('1748-04-04')+19/24;
  const before=midpoint+1/86400;
  const observance=lunar.observanceAfter(rebirth,after,before);
  assert.deepEqual(observance.window,full);
  assert.ok(observance.vigil.instant>before);
  assert.equal(lunar.dateTime(observance.vigil),'1748-04-05 18:00');
  assert.equal(lunar.firstObservanceAfter(rebirth,after,before),day('1748-04-06'));
  assert.equal(lunar.observanceAfter(rebirth,midpoint,before),null);
  assert.equal(lunar.observanceAfter(rebirth,after,midpoint),null);
  assert.equal(lunar.observanceAfter(rebirth,midpoint,midpoint),null);
  const local=lunar.observanceAfter(rebirth,after,before,{localOffsetHours:16,sunsetHour:18.5});
  assert.equal(lunar.dateTime(local.vigil),'1748-04-06 18:30');
  assert.equal(local.vigil.instant,day('1748-04-06')+2.5/24);
  assert.equal(local.feastDay,day('1748-04-07'));
  assert.throws(()=>lunar.observanceAfter(rebirth,after,before,{sunsetHour:24}),/Sunset/);
});

test('sunset counts at window opening and an unavailable second sunset does not select another moon',()=>{
  const moon={...data.moon,fullWindowHours:37};
  const shortened=createLunarCalendar(backend,{...data,moon},calendar);
  const end=day('1748-08-03');
  const atOpening=shortened.observanceAfter(rebirth,startDay,end,{sunsetHour:16});
  assert.equal(shortened.dateTime(atOpening.vigil),'1748-07-02 16:00');
  assert.equal(shortened.observanceAfter(rebirth,startDay,end,{sunsetHour:5}),null);
  const next=shortened.observanceAfter(rebirth,day('1748-07-20'),end,{sunsetHour:5});
  assert.equal(shortened.dateTime(next.vigil),'1748-08-01 05:00');
});

test('the configured phase, sunset number and offset determine the observance date',()=>{
  const lunarObservances={custom:{phase:'new',sunsetOrdinal:1,daysAfterSunset:0}};
  const local=createLunarCalendar(backend,{...data,lunarObservances},calendar);
  const from=day('1748-04-10'),to=day('1748-04-27');
  const result=local.observanceAfter('custom',from,to);
  assert.equal(result.window.kind,'new');
  assert.equal(local.dateTime(result.vigil),'1748-04-19 18:00');
  assert.equal(result.feastDay,result.vigil.day);
  assert.throws(()=>local.observanceAfter('missing',from,to),/Unknown lunar observance/);
  assert.throws(()=>local.observanceInYear('custom',1748),/has no annual date/);
});

test('older moonrise rules still select the first qualifying rise and apply their local offset',()=>{
  const moonriseObservances={custom:{phase:'new',daysAfterMoonrise:0}};
  const legacy={clock:data.clock,defaultCalendar:data.defaultCalendar,calendars:data.calendars,moon:data.moon,moonriseObservances};
  const local=createLunarCalendar(createCalendarBackend(legacy),legacy,calendar);
  const from=day('1748-04-10'),to=day('1748-04-27');
  const [window]=local.windows(from,to);
  assert.equal(window.kind,'new');
  const rise=local.firstMoonrise(window,-8);
  assert.equal(local.firstObservanceAfter('custom',from,to,-8),rise.day);
  assert.equal(local.firstObservanceAfter('custom',rise.instant,to,-8),null);
  assert.equal(local.firstObservanceAfter('custom',from,rise.instant,-8),null);
  assert.throws(()=>local.firstObservanceAfter('missing',from,to),/Unknown moonrise observance/);
});

test('the registry rejects malformed annual dates, sunset rules and ritual windows',()=>{
  const rule=data.lunarObservances[rebirth];
  const validate=override=>createCalendarBackend({...data,lunarObservances:{[rebirth]:{...rule,...override}}});
  assert.throws(()=>validate({phase:'waxing-gibbous'}),/full or new phase/);
  assert.throws(()=>validate({sunsetOrdinal:0}),/positive sunset ordinal/);
  assert.throws(()=>validate({daysAfterSunset:-1}),/nonnegative whole-day offset/);
  assert.throws(()=>validate({afterAnnualDate:{calendar:'DR',month:2,day:29}}),/annual date is invalid/);
  assert.throws(()=>validate({afterAnnualDate:{calendar:'SR',month:3,day:21}}),/fixed calendar/);
  assert.throws(()=>createCalendarBackend({...data,lunarRitualWindows:{[scepter]:{phase:'full',extensionHours:-1}}}),
    /nonnegative whole-hour extension/);
});
