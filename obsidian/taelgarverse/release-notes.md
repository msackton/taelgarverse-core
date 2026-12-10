Taelgarverse 6.0.0

- Open **Taelgarverse: Open Name Explorer** to browse the vault’s name blocks by language, note type, or review status. Use **Review names in active note** to jump straight to the current note’s forms.
- Edit names, components, and epithets in place. Preview your changes, select the individual name-related lint findings you resolved, and use **Save and next** to continue through the review queue.
- Review missing or conflicting YAML pronunciations for the displayed name. Different languages can each have a primary form. Accepting an alternate form’s reading updates only that entry.
- If you used the standalone Name Explorer, disable it in Community plugins. This version reads `Metadata:names:v1` blocks directly. Transfer any decisions you still need from the old JSONL catalog before deleting it.
- Fixed recap titles in campaign interactions when a descriptive title was left blank. The regular title is used and the following header field is preserved.
