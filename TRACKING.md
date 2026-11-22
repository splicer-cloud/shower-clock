# Shower sessions

Opening/returning to the visible page starts a fresh timer. Hiding it (including switching apps or locking) ends the session. This measures foreground app use, not whether water is running. Manual stopwatch Reset does not split the log. Records persist locally in this browser; Export CSV backs them up. Clearing browser data removes local records. Logs are not shared between devices.

Visibility change is the primary end signal, with pagehide as fallback. iOS can kill a process without delivering either: a 15-second durable checkpoint supplies an explicitly estimated end on next launch. Web Locks serialize tracking across tabs (Safari 15.4+); unsupported browsers do not record rather than risk overwriting records.

## Local log and backup

The Log lists completed sessions, newest first, grouped by recorded local start date with daily duration totals. Sessions shorter than 60 seconds are omitted; exactly 60 seconds counts. CSV export works offline. The clock does not upload history or new sessions to Google Sheets. Existing device records remain in the unchanged local storage key; old optional Sheets settings are ignored. This does not read, modify, or delete any earlier Google Sheet entries.

Tests: `node --test tests/*.cjs`
