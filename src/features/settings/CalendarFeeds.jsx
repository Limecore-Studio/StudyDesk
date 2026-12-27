// The calendar-feed subscription panel. Issue #44.
//
// ── Test 3 of the integration policy: invisible when unused ─────────────
//
//   > "No tab, no nav entry, no empty state. It lives in Settings, and a
//      student who doesn't use it never learns it exists."
//
// So this is one row in Settings, with its own page. There is no onboarding
// step, no banner, no badge, and no empty state anywhere else in the app. A
// student who never pastes a URL never sees a single pixel of this feature
// beyond the row that opens it.
//
// ── What it promises, and what it refuses to ────────────────────────────
//
// The help text says what ICS carries and what it does not, because the build
// plan asks for that explicitly: "This is 'due dates arrive on their own',
// not 'Canvas mirrored'; say so in the reply to #44 so nobody expects the
// latter." A feature that quietly under-delivers against an expectation it
// created is worse than one that states its limits up front.
//
// The vendor is named ONLY in the help string, never in code. Every LMS a
// student might be handed exports ICS, so the format is the integration.

import { useCallback, useEffect, useRef, useState } from 'react';
import { activeCourses } from '../../lib/courseOrder.js';
import { useTranslation } from 'react-i18next';
import {
  loadFeeds, addFeed, removeFeed, updateFeed, refreshFeed,
  describeFeedUrl, isDue, mergeFeedItems,
} from '../../lib/calendarFeed.js';
import { courseForItem, sourceCourses, toAssignments, rekeyPlan, allIdsForEvent, applyFeedChanges, rowsToMove } from '../../lib/feedImport.js';
import { readJson, writeJson } from '../../lib/localStore.js';
import * as outbox from '../../lib/outbox.js';
import { assignmentAttachmentOps } from '../../lib/childDeletes.js';
import { withdrawnRows } from '../../lib/feedWithdraw.js';
import { studyDayKey } from '../../lib/studyDay.js';
import { quietly } from '../../lib/staleChunkReload.js';
import { deletions, forgetDeleted, importRows, rememberDeleted, serverView } from '../../lib/feedRevive.js';
import { applyRemotePull } from '../../lib/merge.js';
import { heldDeleteItems } from '../../lib/heldDelete.js';
import { serverNow } from '../../lib/serverClock.js';
import { PickerField } from '../../lib/kit/Pickers.jsx';
import { RowActions } from '../../lib/kit/Menu.jsx';
import { TextField } from '../../lib/kit/Fields.jsx';
import { useConfirm } from '../../lib/useConfirm.js';
import { askCurrent } from '../../lib/askCurrent.js';
import '../../i18n/askStrings.js';

// The UIDs each feed has imported, device-side. Needed for exactly one thing:
// removing a feed's rows when the user unsubscribes. It is NOT the identity
// mechanism — the assignment id is derived from the UID, so re-fetching is
// idempotent without consulting this.
const ITEMS_KEY = 'studydesk-calendar-feed-items';

function loadItems() {
  const v = readJson(ITEMS_KEY, {});
  return v && typeof v === 'object' ? v : {};
}

// 2.0.1: feeds are also refreshed in the background, when the app opens or comes
// back, not only while this page is open. Both ask here first: one refresh of a
// feed at a time, and one that failed is not asked again for half an hour.
const RETRY_MS = 30 * 60 * 1000;
const polling = new Set();
const triedAt = new Map();
const mayPoll = (feed) => isDue(feed) && !polling.has(feed.id) && !(Date.now() - triedAt.get(feed.id) < RETRY_MS);

/** The Settings page, or with `background` just its refreshing (App.jsx). */
export default function CalendarFeeds({ state, dispatch, session, showFlash, background = false }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const sectionRef = useRef(null);
  const [feeds, setFeeds] = useState(() => loadFeeds());
  const [url, setUrl] = useState('');
  const [courseId, setCourseId] = useState('');
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState('');

  const courses = activeCourses(state.courses);
  // v1.19 (#187) — which feed's course-mapping sheet is open.
  const [mapping, setMapping] = useState(null);

  // Read through a ref so the fetch callbacks below keep a stable identity:
  // with `state` in their dependencies, every keystroke anywhere in the app
  // would restart the background poll effect.
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; }, [state]);
  // Each item goes to its source course's mapping, else the feed's default.
  const resolverFor = useCallback((feed) => (item) => courseForItem(item, feed, (id) => {
    const c = stateRef.current.courses?.[id];
    return !!c && !c.deletedAt;
  }), []);
  // The outbox payload carries the row's real `done`: toAssignments always
  // says false, and the reducer keeps a tick locally, but the push used to
  // send the server done = false on every poll until the next diff push
  // corrected it.
  const withDone = useCallback((row) => {
    if (row.revive) return row;
    const cur = stateRef.current.assignments.find((a) => a.id === row.id);
    return cur ? { ...row, done: !!cur.done } : row;
  }, []);

  // limecore#96 — feed rows are keyed to this account and this feed.
  const userId = session?.user?.id || null;
  const scopeFor = useCallback((feed) => ({ userId, feedUrl: feed.url }), [userId]);
  // The ids of these items' rows as they are now, scoped or from before.
  const existingIds = useCallback(async (items, scope) => {
    const have = new Set(stateRef.current.assignments.map((a) => a.id));
    const out = [];
    for (const it of items) for (const id of await allIdsForEvent(it.uid, scope)) if (have.has(id)) out.push(id);
    return out;
  }, []);

  // StudyDesk#502: the feed can be removed during any wait of a refresh. Asked
  // again after each, before anything is written.
  const isRemoved = (feed) => !loadFeeds().some((f) => f.id === feed.id);
  // StudyDesk#506: true until this subscription's first import has landed.
  const isFirstImport = (feed) => Boolean(loadFeeds().find((f) => f.id === feed.id)?.firstImport);

  const applyItems = useCallback(async (feed, items) => {
    const previous = loadItems()[feed.id] || [];
    const { items: merged, added, updated, removed, changes } = mergeFeedItems(previous, items);
    const scope = scopeFor(feed);

    // limecore#96: rows imported under an older id move to the scoped one
    // first, keeping the user's edits; the pusher swaps them on the server.
    // Read from one snapshot: dispatches below apply in order, after it.
    const before = stateRef.current;
    const moves = await rekeyPlan(merged, scope, before.assignments, before.attachments);
    // A row that could not move (it has attachments) keeps being updated under
    // its older id, rather than gaining a duplicate under the new one.
    const stays = new Map();
    const moved = new Set(moves.map((m) => m.to));
    const had = new Set(before.assignments.map((a) => a.id));
    for (const item of merged) {
      if (!item?.uid) continue;
      const [scoped, ...older] = await allIdsForEvent(item.uid, scope);
      if (had.has(scoped) || moved.has(scoped)) continue;
      const old = older.find((id) => had.has(id));
      if (old) stays.set(scoped, old);
    }
    const candidates = (await toAssignments(merged, resolverFor(feed), scope))
      .map((row) => (stays.has(row.id) ? { ...row, id: stays.get(row.id) } : row));
    const fromOf = new Map(moves.map((m) => [m.to, m.from]));
    // StudyDesk#235: only what the feed changed, onto the user's own row.
    const changed = (list) => {
      const byId = new Map(list.map((a) => [a.id, a]));
      return applyFeedChanges(candidates, changes, (id) => byId.get(id) || byId.get(fromOf.get(id)));
    };

    // Signed in, the server's copies are looked at before anything is written
    // (lib/feedRevive.js). A new subscription asks about every row.
    const first = Boolean(session) && isFirstImport(feed);
    let view = null;
    let queued = [];
    if (session) {
      const ids = candidates
        .filter((c) => first || moves.length || changes.has(c.uid))
        .map((c) => c.id);
      if (ids.length) {
        let server;
        try {
          server = await (await quietly(() => import('../../lib/sync.js'))).assignmentStates(ids);
        } catch {
          return isRemoved(feed) ? null : { unchecked: true };
        }
        // Another run of this import may have finished during the wait.
        if (first && !isFirstImport(feed)) return null;
        queued = [...outbox.queuedItems(), ...heldDeleteItems()];
        view = serverView(server, queued);
      }
    }
    if (isRemoved(feed)) return null;

    const now = stateRef.current;
    const here = new Set(now.assignments.map((a) => a.id));
    const gone = new Set([...had].filter((id) => !here.has(id)));
    let local = now.assignments;
    if (view) {
      // The server's live copies first, as a pull would: the newer one wins.
      const pulled = view.alive.filter((r) => !gone.has(r.id));
      if (pulled.length) {
        local = applyRemotePull(now, { assignments: pulled }).assignments;
        dispatch({ type: 'MERGE_REMOTE', remote: { assignments: pulled } });
      }
    }
    const fresh = changed(local);
    let rows = fresh;
    if (view) {
      const courses = now.courses || {};
      rows = importRows(candidates, fresh, {
        view,
        queued,
        ledger: deletions(),
        adding: (c) => changes.get(c.uid) === 'added' || moved.has(c.id),
        first: first || moves.length > 0,
        gone,
        // A row about to move is found under its new id.
        local: new Map(local.map((a) => [a.id, a])
          .concat(moves.map((m) => [m.to, local.find((a) => a.id === m.from)]).filter(([, a]) => a))),
        live: (id) => Boolean(courses[id] && !courses[id].deletedAt),
        now: serverNow(),
      });
    }
    const written = new Set(rows.map((r) => r.id));
    for (const move of moves) {
      // The account already has this row, or a user deleted it there: the row
      // under the older id goes, and nothing is moved over the server's.
      if (view && view.rows.has(move.to) && !(view.dead(move.to) && written.has(move.to))) {
        dispatch({ type: 'DELETE_ASSIGNMENT', id: move.from });
      } else {
        dispatch({ type: 'REKEY_ASSIGNMENT', ...move });
      }
    }
    if (first) updateFeed(feed.id, { firstImport: false });
    forgetDeleted(rows.filter((r) => r.revive).map((r) => r.id));
    for (const row of rows) {
      // `row` is passed as a field, NOT spread: it carries a `type` of its
      // own and spreading it would overwrite the action's discriminator.
      dispatch({ type: 'UPSERT_ASSIGNMENT', row });
      if (session) outbox.enqueue('upsert_assignment', withDone(row));
    }

    // A UID that vanished from the feed is withdrawn upstream, so its row goes
    // too. Only reachable on a SUCCESSFUL fetch — see refreshFeed's contract.
    // StudyDesk#490: except one that is past, done, or has a file.
    let deleted = [];
    let kept = [];
    if (removed > 0) {
      const missing = previous.filter((p) => !merged.some((m) => m.uid === p.uid));
      // Listed before the waits, so removing the feed now takes the new rows too.
      writeJson(ITEMS_KEY, { ...loadItems(), [feed.id]: [...merged, ...missing] });
      const gone = [];
      for (const item of missing) {
        gone.push({ item, ids: await existingIds([item], scope) });
      }
      ({ remove: deleted, keep: kept } = await withdrawnRows(gone, {
        assignments: stateRef.current.assignments,
        attachments: stateRef.current.attachments,
        today: studyDayKey(new Date(), 0),
        serverTouched: session && (async (ids, today) => (
          await quietly(() => import('../../lib/sync.js'))).touchedAssignments(ids, today)),
      }));
      if (isRemoved(feed)) return null;
      // StudyDesk#508: recorded, so the event's return brings the row back.
      const at = serverNow();
      if (session) rememberDeleted(deleted, 'app', at);
      for (const id of deleted) {
        dispatch({ type: 'DELETE_ASSIGNMENT', id });
        if (session) outbox.enqueue('delete_assignment', { id, at });
      }
    }

    // Kept items stay listed, so unsubscribing still removes their rows.
    const listed = [...merged, ...kept];
    // Read again: another feed may have been saved during the awaits above.
    writeJson(ITEMS_KEY, { ...loadItems(), [feed.id]: listed });
    return { added: added - Math.max(0, fresh.length - rows.length), updated, removed: deleted.length, total: listed.length };
  }, [dispatch, session, resolverFor, withDone, scopeFor, existingIds]);

  const doRefresh = useCallback(async (feed, { quiet = false } = {}) => {
    setBusy(feed.id);
    setErr('');
    try {
      const res = await refreshFeed(feed);
      if (isRemoved(feed)) return;
      if (!res.ok) {
        updateFeed(feed.id, { lastError: res.code, lastFetchedAt: feed.lastFetchedAt });
        setFeeds(loadFeeds());
        // Every failure code gets its own sentence. "Something went wrong"
        // is not actionable; "your browser will not allow this, use the
        // Android app" is.
        if (!quiet) showFlash(t(`feed.err.${res.code}`, t('feed.err.network')));
        return;
      }
      const counts = await applyItems(feed, res.items);
      if (!counts) return;
      if (counts.unchecked) {
        // StudyDesk#506: nothing imported, and still the first import.
        updateFeed(feed.id, { lastError: 'account' });
        setFeeds(loadFeeds());
        if (!quiet) showFlash(t('feed.err.account'));
        return;
      }
      updateFeed(feed.id, {
        lastFetchedAt: new Date().toISOString(),
        lastError: null,
        // StudyDesk#511: a guest's feed stays new to the account it signs in to.
        ...(session ? { firstImport: false } : {}),
        itemCount: counts.total,
        repeating: res.repeating || 0,
        label: feed.label || res.name || null,
      });
      setFeeds(loadFeeds());
      if (!quiet) showFlash(t('feed.synced', { added: counts.added, updated: counts.updated }));
    } finally {
      setBusy(null);
    }
  }, [applyItems, session, showFlash, t]);

  // Poll on mount, quietly, for anything past its cadence. Quiet because this
  // runs without the user asking: a flash saying "0 added" every time they
  // open Settings would be noise, and a flash reporting a network error for a
  // background fetch they did not request would be alarming rather than
  // useful. The error is still recorded and shown on the row.
  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      if (document.visibilityState === 'hidden') return;
      for (const feed of loadFeeds()) {
        if (cancelled) return;
        if (!mayPoll(feed)) continue;
        polling.add(feed.id);
        triedAt.set(feed.id, Date.now());
        try { await doRefresh(feed, { quiet: true }); } finally { polling.delete(feed.id); }
      }
    };
    void poll();
    document.addEventListener('visibilitychange', poll);
    return () => { cancelled = true; document.removeEventListener('visibilitychange', poll); };
  }, [doRefresh]);

  const onAdd = async () => {
    setErr('');
    const res = addFeed({ url, label: null });
    if (!res.ok) { setErr(t(`feed.err.${res.error}`)); return; }
    const feed = { ...res.feed, courseId: courseId || null, firstImport: true };
    updateFeed(feed.id, { courseId: feed.courseId, firstImport: true });
    setUrl('');
    setCourseId('');
    setFeeds(loadFeeds());
    await doRefresh(feed);
  };

  // v1.19 (#187) — a mapping change re-files the items already imported from
  // that feed. Only rows that still exist are touched: one the user deleted
  // stays deleted until the feed itself brings it back.
  const saveMapping = async (feed, courseMap) => {
    updateFeed(feed.id, { courseMap });
    const next = { ...feed, courseMap };
    setFeeds(loadFeeds());
    setMapping(null);
    const items = loadItems()[feed.id] || [];
    const rows = await toAssignments(items, resolverFor(next), scopeFor(feed));
    const live = (id) => !!stateRef.current.courses?.[id] && !stateRef.current.courses[id].deletedAt;
    const moved = rowsToMove(rows, items, courseMap, stateRef.current.assignments, live);
    for (const row of moved) {
      dispatch({ type: 'UPSERT_ASSIGNMENT', row });
      if (session) outbox.enqueue('upsert_assignment', row);
    }
    showFlash(t('feed.mapSaved', { n: moved.length }));
  };

  const onRemove = async (feed) => {
    // StudyDesk#528: asked first, with the number of rows that will go.
    // limecore#96: whichever id each row has, scoped or older.
    const asked = await askCurrent(confirm, async () => {
      const found = await existingIds(loadItems()[feed.id] || [], scopeFor(feed));
      return { ids: found, message: t('ask.feedBody', { count: found.length }), title: t('ask.feedTitle'), confirmLabel: t('ask.remove') };
    });
    if (!asked) return;
    const { ids } = asked;
    // The rows this feed created go with it. Leaving them would be worse than
    // either alternative: the user unsubscribed, and a hundred orphaned
    // deadlines they cannot trace back to anything is not a kindness.
    const row = sectionRef.current?.querySelector(`[data-feed="${feed.id}"]`);
    const after = (row?.nextElementSibling?.matches('.feed-row') && row.nextElementSibling)
      || (row?.previousElementSibling?.matches('.feed-row') && row.previousElementSibling) || null;
    // StudyDesk#502: gone before anything below, so a refresh stops now.
    removeFeed(feed.id);
    // StudyDesk#506: adding this address again brings these back.
    const at = serverNow();
    if (session) rememberDeleted(ids, 'app', at);
    for (const id of ids) {
      dispatch({ type: 'DELETE_ASSIGNMENT', id });
      if (session) outbox.enqueue('delete_assignment', { id, at });
    }
    // StudyDesk#244: and their attachments, rows and files.
    if (session) for (const [k, p] of assignmentAttachmentOps(stateRef.current.attachments, ids)) {
      outbox.enqueue(k, p);
      // They stay gone if the rows come back.
      dispatch({ type: 'DELETE_ATTACHMENT', id: p.id });
    }
    const next = loadItems();
    delete next[feed.id];
    writeJson(ITEMS_KEY, next);
    setFeeds(loadFeeds());
    showFlash(t('feed.removed', { count: ids.length, n: ids.length }));
    // To the next feed, else the section itself (its button is disabled).
    setTimeout(() => (after?.querySelector('.kit-row-more') || sectionRef.current)?.focus(), 0);
  };

  if (background) return null;

  return (
    <div className="sv2-section" ref={sectionRef} tabIndex={-1}>
      <p className="sv2-note" style={{ marginTop: 0 }}>{t('feed.help')}</p>
      {/* The limits, stated before the input rather than after a failure. */}
      <p className="sv2-note">{t('feed.limits')}</p>

      {feeds.map((feed) => (
        <div key={feed.id} data-feed={feed.id} className="feed-row">
          <div className="feed-row-main">
            <div className="feed-row-name">{feed.label || describeFeedUrl(feed.url)}</div>
            <div className="feed-row-meta">
              {/* Host only. The PATH of a feed URL is the secret — it is
                  what makes it a capability URL — so it is never shown,
                  not even to the person who pasted it. */}
              {describeFeedUrl(feed.url)}
              {feed.itemCount > 0 && ` · ${t('feed.itemCount', { count: feed.itemCount })}`}
            </div>
            {feed.lastError && (
              <div className="feed-row-err">{t(`feed.err.${feed.lastError}`, t('feed.err.network'))}</div>
            )}
            {/* Repeating events import as one occurrence. Said on the row
                rather than buried in help text, because the student who
                needs to know is the one looking at a term of lectures
                that arrived as a single date. */}
            {feed.repeating > 0 && (
              <div className="feed-row-note">{t('feed.repeatingNote', { count: feed.repeating })}</div>
            )}
          </div>
          {sourceCourses(loadItems()[feed.id]).length > 0 && (
            <button className="btn-outline btn-sm" onClick={() => setMapping(feed)}>{t('feed.mapCourses')}</button>
          )}
          <button
            className="btn-outline btn-sm"
            onClick={() => doRefresh(feed)}
            disabled={busy === feed.id}
          >
            {busy === feed.id ? t('feed.syncing') : t('feed.refresh')}
          </button>
          <RowActions label={feed.label || describeFeedUrl(feed.url)}
            deleteLabel={t('ask.remove')} onDelete={() => onRemove(feed)} />
        </div>
      ))}

      <TextField
        label={t('feed.urlLabel')}
        type="url"
        inputMode="url"
        value={url}
        onChange={(v) => { setUrl(v); setErr(''); }}
        placeholder="https://…"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
      />
      {courses.length > 0 && (
        <div className="input-group">
          <PickerField label={t('feed.courseLabel')} value={courseId}
            options={[{value:'',label:t('feed.noCourse')},...courses.map((c)=>({value:c.id,label:c.name,mark:c.color}))]}
            onChange={setCourseId} />
        </div>
      )}
      {err && <div className="feed-row-err">{err}</div>}
      <div className="sv2-action">
        <button className="btn" onClick={onAdd} disabled={!url.trim() || busy !== null}>
          {t('feed.subscribe')}
        </button>
      </div>
      <p className="sv2-note">{t('feed.deviceOnly')}</p>
      {mapping && (
        <FeedCourseMap
          feed={mapping}
          sources={sourceCourses(loadItems()[mapping.id])}
          courses={courses}
          onSave={(map) => saveMapping(mapping, map)}
          onClose={() => setMapping(null)}
          t={t}
        />
      )}
    </div>
  );
}

// v1.19 (#187) — one row per source course found in the feed, each mapped to
// a StudyDesk course or left on the feed's default ("Not mapped"). Stored on
// the feed, so it stays on this device with the subscription itself.
function FeedCourseMap({ feed, sources, courses, onSave, onClose, t }) {
  const [map, setMap] = useState(() => ({ ...(feed.courseMap || {}) }));
  const set = (key, courseId) => setMap((m) => {
    const next = { ...m };
    if (courseId) next[key] = courseId; else delete next[key];
    return next;
  });
  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="feed-map-title" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title" id="feed-map-title">{t('feed.mapTitle')}</div>
        <p className="sv2-note" style={{ marginTop: 0 }}>{t('feed.mapHelp')}</p>
        {sources.map((src) => (
          <div key={src.key} className="input-group">
            <PickerField label={t('feed.mapSource', { label: src.label, n: src.count })} value={map[src.key] || ''}
              options={[{value:'',label:t('feed.notMapped')},...courses.map((c)=>({value:c.id,label:c.name,mark:c.color}))]}
              onChange={(v) => set(src.key, v)} />
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <button className="btn" onClick={() => onSave(map)}>{t('common.save')}</button>
          <button className="btn-outline" onClick={onClose}>{t('common.cancel')}</button>
        </div>
      </div>
    </div>
  );
}
