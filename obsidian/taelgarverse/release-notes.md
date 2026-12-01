Taelgarverse 3.5.0

- The calendar and `taelgar-events` now show the same one-off event whether a note uses `DR` and `DR_end` or an equivalent `calendarEvents.once` in any registered calendar. Using both forms on a note shows the event once.
- In the calendar, select a campaign under **Sessions** to see session titles on each day they cover. **Additional events** shows births, deaths, creations, destructions, and dated list entries. Month- and year-only dates appear under **Dates with limited precision**.
- Timelines accept calendar-qualified `from` and `through` bounds. Use `includeRecurring: [annual]` or `[lunar]` to select recurring events from the chosen sources, and `includeLifecycle: [born, died]` to select specific lifecycle events.
- Translate dates in Reading View and Live Preview with inline fields such as `(DR:: 1748-03-17){as=CY format=long}`. Move the cursor into a date in Live Preview to edit its source.
- Use a `taelgar-date-review` block to find malformed dates and open the source line. Ranges need an end field such as `DR_end::`. A repeated start or unsupported calendar is flagged and the entry is skipped.
