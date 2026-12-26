# StudyDesk

Academic tracker in plain JS. It shares one Supabase project with Nexus Command Center (NCC) and LimeLog, has real users, and old versions stay installed from F-Droid.

- PRs go into `develop`. Merges, `main` and tags are the owner's call.
- StudyDesk is the only writer of its tables, except `subjects` and `grades`, which NCC also upserts. Migrations only add columns and tables, ship RLS with every new table, and need the owner's OK before they're applied: put the SQL file in the PR.
- `planned_sessions` and `timetable_entries` are plans, not study. Never write them to `study_sessions`.
- Android build: `cd android && ./gradlew-quiet assembleDebug`. If it fails, look in `android/capacitor-cordova-android-plugins/` first.
- Work is tracked in this repo's issues. File bugs and follow-ups as you find them and put `Closes #N` in the PR. Security, ops and business go in the private `Limekana/limecore`, never here.
