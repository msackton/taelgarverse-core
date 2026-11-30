import {readFileSync} from 'node:fs';
import {calendarDefinitionsPath, parseVaultCalendar} from '../../src/calendar-engine.mjs';

const file = new URL('../fixtures/calendar-vault/' + calendarDefinitionsPath, import.meta.url);
export const {data, backend} = parseVaultCalendar(readFileSync(file, 'utf8'));
export const {resolveDate, dateAtHour, dateCandidatesAtHour, convertDate} = backend;
export const drMonthLengths = data.calendars.DR.monthLengths;
