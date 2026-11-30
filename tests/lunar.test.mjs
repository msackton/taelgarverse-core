import test from 'node:test';
import assert from 'node:assert/strict';
import {createCampaignCalendar} from '../src/campaign-calendar.mjs';
import {createLunarCalendar} from '../src/lunar.mjs';
import {backend,data} from './helpers/calendar.mjs';

const calendar=createCampaignCalendar(backend,data);
const lunar=createLunarCalendar(backend,data,calendar);
const day=date=>calendar.parseDate(date).start;
const startDay=day('1748-07-01');
const start=startDay+16/24;
const peak=day('1748-07-03');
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

test('the principal quarters are half lit and DR has no leap day',()=>{
  assert.equal(lunar.phase(peak+7.375).name,'Last quarter');
  assert.equal(lunar.phase(peak-7.375).name,'First quarter');
  assert.ok(Math.abs(lunar.phase(peak+7.375).illumination-0.5)<1e-12);
  assert.equal(day('1748-03-01')-day('1748-02-28'),1);
  assert.equal(lunar.phase(day('1748-03-01')).phase,lunar.phase(day('1748-02-28')+1).phase);
});

test('window widths come from the vault definition',()=>{
  const moon={...data.moon,fullWindowHours:65,newWindowHours:63};
  const updated=createLunarCalendar(backend,{...data,moon},calendar);
  const [full,fresh]=updated.windows(start,day('1748-07-29'));
  assert.equal(updated.dateTime(full.start),'1748-07-01 16:00');
  assert.equal(updated.dateTime(full.crossing),'1748-07-03 00:30');
  assert.equal(updated.dateTime(full.endExclusive),'1748-07-04 09:00');
  assert.equal(updated.dateTime(fresh.start),'1748-07-16 11:00');
  assert.equal(updated.dateTime(fresh.crossing),'1748-07-17 18:30');
  assert.equal(updated.dateTime(fresh.endExclusive),'1748-07-19 02:00');
});

test('a known opposition can calibrate both full and dark windows',()=>{
  const {fullWindowStart,...settings}=data.moon;
  const moon={...settings,fullMoon:'DR 1748-07-03 00:00'};
  const calibrated=createLunarCalendar(backend,{...data,moon},calendar);
  assert.deepEqual(calibrated.windows(start,start+30),lunar.windows(start,start+30));
});

test('invalid lunar inputs and competing anchors are rejected',()=>{
  for(const bad of [NaN,Infinity,-Infinity,'1748-04-06'])assert.throws(()=>lunar.phase(bad),/finite day/);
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
