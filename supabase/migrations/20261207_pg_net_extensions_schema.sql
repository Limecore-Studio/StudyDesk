-- StudyDesk#353 (limecore#136 follow-up, v1.23).
--
-- 20261204_pending_deletions.sql ran `create extension if not exists pg_net;`
-- with no schema, so Postgres recorded the extension in `public` and the
-- security advisor flagged 0014 "Extension in Public". Every pg_net object
-- (net.http_post, net._http_response, ...) lives in the `net` schema either
-- way; only the extension's own record moves.
--
-- Applied to prod on 2026-12-07 (~10:17 UTC), right after the #136 migration
-- and before delete-account v13 was deployed, so nothing had used pg_net yet.
-- The erase-due-deletions cron job calls net.http_post by name and is
-- unaffected. Re-running is safe: pg_net keeps no state worth keeping (its
-- response table holds ~6 h of request results).

drop extension if exists pg_net;
create extension if not exists pg_net with schema extensions;
