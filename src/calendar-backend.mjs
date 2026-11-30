// Node entry point. Browser and Obsidian adapters use the host-independent calendar engine.
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {loadSettings} from './config.mjs';
import {calendarDefinitionsPath, parseVaultCalendar} from './calendar-engine.mjs';

export {createCalendarBackend} from './calendar-engine.mjs';

export function loadCalendarBackend(vaultDir = loadSettings(undefined, {vaultOnly: true}).vault_dir) {
  const file = path.join(vaultDir, calendarDefinitionsPath);
  return parseVaultCalendar(readFileSync(file, 'utf8')).backend;
}

let activeBackend;
function configuredBackend() {
  return activeBackend ??= loadCalendarBackend();
}

export const resolveDate = value => configuredBackend().resolveDate(value);
export const dateAtHour = (hour, calendar) => configuredBackend().dateAtHour(hour, calendar);
export const dateCandidatesAtHour = (hour, calendar) => configuredBackend().dateCandidatesAtHour(hour, calendar);
export const convertDate = (value, target) => configuredBackend().convertDate(value, target);
