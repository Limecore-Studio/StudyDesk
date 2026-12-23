// StudyDesk#365 — holidays and breaks on this device, and their sync.
// Loaded on demand with the screens that use breaks (Calendar, Timetable,
// Stats), so the startup bundle carries none of it.
//
// Same shape as gpaOfficialStore.js / counterStore.js: its own localStorage
// key, `sd-breaks`, listed in accountWipe's ACCOUNT_LOCAL_KEYS so sign-out,
// account deletion and another account signing in clear it; the local-data
// epoch guards against a copy read under the previous account (limecore#104).
// Writes are queued only while signed in; a guest's breaks stay on the device
// and go up on the first refresh after signing in (unsyncedBreaks).
//
// Other devices learn of a change when one of those screens opens
// (refreshBreaks), not from a live hint: breaks change a few times a year,
// and a hint handler would cost the startup bundle what a pull on open does
// not.

import { quietly } from './staleChunkReload.js';
import { supabase } from './supabase.js';
import * as outbox from './outbox.js';
import { heldDeleteItems } from './heldDelete.js';
import { isPageStale, localDataEpoch } from './deviceOwner.js';
import { stampNow } from './serverClock.js';
import { mergeBreaks, unsyncedBreaks } from './breaks.js';

export const BREAKS_KEY = 'sd-breaks';

let entries = load();
let loadedEpoch = localDataEpoch();
const listeners = new Set();

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(BREAKS_KEY) || 'null');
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
    try { localStorage.setItem(BREAKS_KEY, JSON.stringify({ entries: next })); } catch { /* storage full or blocked */ }
  }
  for (const l of listeners) l();
}

/** Every break on the device, tombstones included (filter with liveBreaks). */
export function getBreaks() {
  return current();
}

export function subscribeBreaks(listener) {
  listeners.add(listener);
  const onStorage = (e) => { if (e.key === BREAKS_KEY) { entries = load(); listener(); } };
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

async function enqueueIfSignedIn(entry) {
  const epoch = loadedEpoch;
  if (await signedIn() && localDataEpoch() === epoch) outbox.enqueue('upsert_break', entry);
}

function write(entry) {
  commit([...current().filter((b) => b.id !== entry.id), entry]);
  return enqueueIfSignedIn(entry);
}

/** Add (no id) or edit a break: `{ id?, name, startDate, endDate, termId? }`. */
export async function saveBreak({ id, name, startDate, endDate, termId }) {
  const entry = {
    id: id || crypto.randomUUID(),
    name: (name || '').trim(),
    startDate,
    endDate,
    termId: termId || null,
    updatedAt: stampNow(),
    deletedAt: null,
  };
  await write(entry);
  return entry.id;
}

/**
 * Delete a break: a tombstone, so the delete reaches every device. Written here
 * only: the caller holds `entry` for the undo window (lib/heldDelete.js), and
 * `undo` puts the break back.
 */
export function removeBreak(id) {
  const cur = current().find((b) => b.id === id);
  if (!cur) return null;
  const stamp = stampNow();
  const entry = { ...cur, updatedAt: stamp, deletedAt: stamp };
  const put = (b) => commit([...current().filter((x) => x.id !== id), b]);
  put(entry);
  return { entry, undo: () => put(cur) };
}

/** Pull the server's breaks, keep the newer of each, push what it lacks. */
export async function refreshBreaks() {
  if (!(await signedIn())) return;
  const epoch = loadedEpoch;
  const { pullBreaks } = await quietly(() => import('./breakSync.js'));
  const pulled = await pullBreaks();
  if (pulled == null || localDataEpoch() !== epoch) return;
  const local = current();
  const merged = mergeBreaks(local, pulled);
  if (JSON.stringify(merged) !== JSON.stringify(local)) commit(merged);
  // A delete still in its undo window is not sent from here.
  const held = new Set(heldDeleteItems().map((i) => i.payload?.id));
  for (const b of unsyncedBreaks(local, pulled)) if (!held.has(b.id)) outbox.enqueue('upsert_break', b);
}
