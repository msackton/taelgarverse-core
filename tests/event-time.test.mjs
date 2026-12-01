import test from 'node:test';
import assert from 'node:assert/strict';
import {data} from './helpers/calendar.mjs';
import {eventCalendarRuntime,eventTimeOverlaps,eventProjectionStatus,formatEventTime,
  isDefinitelyOngoing,resolveEventTime,sameEventTime} from '../src/event-time.mjs';

const runtime=eventCalendarRuntime(data);
const time=(start,end,options)=>resolveEventTime(runtime.backend,start,end,options);

test('one-off dates compare across reckonings and retain their authoring precision',()=>{
  const day=time('1748-3-17');
  assert.ok(sameEventTime(day,time('CY 5881-01-01')));
  assert.ok(sameEventTime(day,time('1748/76','1748-03-17')));
  assert.equal(day.first.value,'1748-3-17');
  for(const source of ['DR 1748-03-17','CY 5881-01-01','DN Nayan 191-02-23']){
    for(const target of ['DR','CY','DN','SR']){
      for(const style of [undefined,'short','long']){
        assert.equal(formatEventTime(time(source),target,runtime,{style}),
          formatEventTime(day,target,runtime,{style}));
        assert.equal(formatEventTime(time(source+' 14:00'),target,runtime,{style}),
          formatEventTime(time('DR 1748-03-17 14:00'),target,runtime,{style}));
      }
    }
  }
  const march=time('1748-03'),regnalMarch=time('SR 3-03 Arryn III');
  assert.ok(sameEventTime(march,regnalMarch));
  for(const target of ['DR','SR','CY','DN']){
    for(const style of [undefined,'short','long']){
      assert.equal(formatEventTime(regnalMarch,target,runtime,{style}),formatEventTime(march,target,runtime,{style}));
    }
  }
  assert.equal(formatEventTime(regnalMarch,'DR',runtime),'March 1748');
  assert.equal(formatEventTime(march,'SR',runtime),'SR 3-03 Arryn III');
  assert.equal(formatEventTime(day,'CY',runtime),'CY 5881-01-01');
  assert.equal(formatEventTime(time('CY 3902'),'DR',runtime),'CY 3902');
  assert.equal(eventProjectionStatus(time('CY 3902'),'DR',runtime),'unavailable');
  assert.equal(formatEventTime(time('CY 5192'),'DR',runtime),'within March 17, 1059 DR – March 16, 1060 DR');
  assert.equal(formatEventTime(time('DN Nayan 192-11-01'),'DR',runtime,{style:'short'}),'Nov 16, 1749 DR');
  assert.equal(time('SR 1 Robert I').first.precision,'year');
  assert.throws(()=>time('CY 3902',undefined,{calendar:'DR'}));
});

test('period points, bounded spans and unknown ends have different membership and labels',()=>{
  const birth=time(1662),summer=time('1709-06','1709-08'),unknown=time('1709-06','');
  assert.equal(birth.exactDays,false);
  assert.ok(eventTimeOverlaps(birth,time('1662-06').ranges));
  assert.equal(isDefinitelyOngoing(birth,time('1662-06-15').startHour),false);
  assert.equal(formatEventTime(birth,'DR',runtime),'DR 1662');
  assert.equal(isDefinitelyOngoing(summer,time('1709-07-01').startHour),true);
  assert.equal(isDefinitelyOngoing(summer,time('1709-06-15').startHour),false);
  assert.equal(formatEventTime(summer,'DR',runtime),'June 1709 - August 1709');
  assert.ok(sameEventTime(summer,time('1709-06 to 1709-08')));
  assert.equal(unknown.endState,'unknown');
  assert.ok(!sameEventTime(unknown,time('1709-06')));
  assert.ok(!eventTimeOverlaps(unknown,time('1709-12').ranges));
  assert.ok(!sameEventTime(time('1709-06','1709-06'),time('1709-06')));
  assert.throws(()=>time('1750','1709'),/precedes/);
});

test('disjoint regnal possibilities never match the winter between them',()=>{
  const anniversary=time('SR 1-09 Robert I');
  assert.equal(anniversary.ranges.length,2);
  assert.ok(eventTimeOverlaps(anniversary,time('1713-09-12').ranges));
  assert.ok(eventTimeOverlaps(anniversary,time('1714-09-11').ranges));
  assert.equal(eventTimeOverlaps(anniversary,time('1714-01').ranges),false);
  assert.equal(eventProjectionStatus(anniversary,'DR',runtime),'ambiguous');
  assert.equal(formatEventTime(anniversary,'DR',runtime),'SR 1-09 Robert I');
});

test('old DR-only readers keep date labels, uncertainty, and style variants',()=>{
  const dr=eventCalendarRuntime();
  const authored=resolveEventTime(dr.backend,'1740-06-15','1740-07',{uncertainEnd:true});
  assert.equal(formatEventTime(authored,undefined,dr),'June 15th, 1740 - (July 1740)');
  const day=resolveEventTime(dr.backend,'1749-03-17');
  assert.equal(formatEventTime(day,undefined,dr,{style:'short'}),'Mar 17, 1749 DR');
  assert.throws(()=>dr.backend.resolveDate('CY 3902'),/Unknown calendar/);
});

test('date readers accept definitions without the optional month-grid presentation',()=>{
  const definitions=structuredClone(data);
  delete definitions.calendars.DR.weekdays;
  delete definitions.calendars.DR.weekdayAnchor;
  const calendar=eventCalendarRuntime(definitions);
  const date=resolveEventTime(calendar.backend,'DN Nayan 191-02-23');
  assert.equal(formatEventTime(date,'DR',calendar),'March 17th, 1748');
  assert.equal(calendar.civil.dateString((date.startHour-calendar.civil.firstHour)/24),'1748-03-17');
  assert.ok(calendar.lunar.anchorLabel);
});
