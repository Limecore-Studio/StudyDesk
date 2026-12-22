// StudyDesk#352 — official GPA figures on this device, and their sync.
// Loaded on demand with GPA history, so the startup bundle carries none of it.
//
// Same shape as counterStore.js: its own localStorage key, `sd-gpa-official`,
// listed in accountWipe's ACCOUNT_LOCAL_KEYS so sign-out, account deletion and
// another account signing in clear it; the local-data epoch guards against a
// copy read under the previous account (limecore#104). Writes are queued only
// while signed in; a guest's figures stay on the device and go up on the
// first refresh after signing in (unsyncedOfficial).

import { quietly } from './staleChunkReload.js';
import { supabase } from './supabase.js';
import * as outbox from './outbox.js';
import { isPageStale, localDataEpoch } from './deviceOwner.js';
import { officialKey, mergeOfficial, unsyncedOfficial } from './gpaOfficial.js';

export const OFFICIAL_KEY = 'sd-gpa-official';

let entries = load();
let loadedEpoch = localDataEpoch();
const listeners = new Set();

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(OFFICIAL_KEY) || 'null');
    return Array.isArray(s?.entries) ? s.entries : [];
  } catch {
    return [];
  }
}

function current() {
  const epoch = localDataEpoch();
  if (epoch !== loadedEpoch) {
    loadedEpoch = epoch;
    entries = load();
  }
  return entries;
}

function commit(next) {
  entries = next;
  if (!isPageStale()) {
    try { localStorage.setItem(OFFICIAL_KEY, JSON.stringify({ entries: next })); } catch { /* storage full or blocked */ }
  }
  for (const l of listeners) l();
}

export function getOfficial() {
  return current();
}

export function subscribeOfficial(listener) {
  listeners.add(listener);
  const onStorage = (e) => { if (e.key === OFFICIAL_KEY) { entries = load(); listener(); } };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(listener); window.removeEventListener('storage', onStorage); };
}

async function signedIn() {
  try {
    const { data } = await supabase.auth.getSession();
    return Boolean(data?.session);
  } catch {
    return false;
  }
}

// `id` is the natural key, for the outbox's coalescing only (one pending
// write per term); the server row's id is derived from the account at push.
const queue = (e) => outbox.enqueue('upsert_gpa_official', { ...e, id: officialKey(e.scope, e.schoolYear, e.period) });

async function enqueueIfSignedIn(entry) {
  const epoch = loadedEpoch;
  if (await signedIn() && localDataEpoch() === epoch) queue(entry);
}

/**
 * Set (value a number) or clear (value null) the official figure of a term
 * (`scope` 'term') or a school year ('year'). Clearing keeps the row with a
 * null figure, so it syncs like any other edit.
 */
export async function setOfficial({ scope, schoolYear, period, value, gradeMode, inCumulative = true }) {
  const key = officialKey(scope, schoolYear, period);
  const entry = {
    scope,
    schoolYear: (schoolYear || '').trim(),
    period: scope === 'year' ? '' : (period || '').trim(),
    value: value ?? null,
    gradeMode,
    inCumulative: inCumulative !== false,
    updatedAt: new Date().toISOString(),
  };
  const list = current().filter((e) => officialKey(e.scope, e.schoolYear, e.period) !== key);
  commit([...list, entry]);
  await enqueueIfSignedIn(entry);
}

/** Pull the server's figures, keep the newer of each, push what it lacks. */
export async function refreshOfficial() {
  if (!(await signedIn())) return;
  const epoch = loadedEpoch;
  const { pullOfficial } = await quietly(() => import('./gpaOfficialSync.js'));
  const pulled = await pullOfficial();
  if (pulled == null || localDataEpoch() !== epoch) return;
  const local = current();
  const merged = mergeOfficial(local, pulled);
  if (JSON.stringify(merged) !== JSON.stringify(local)) commit(merged);
  for (const e of unsyncedOfficial(local, pulled)) queue(e);
}
