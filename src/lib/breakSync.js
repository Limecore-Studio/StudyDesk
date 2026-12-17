// StudyDesk#365 — push and pull of study_breaks. Loaded on demand (the
// outbox's upsert_break, and breakStore's refresh), so the startup bundle
// carries none of it. A delete is the same upsert with deleted_at set: the
// row is a snapshot, and set_updated_at lets the newer write (or the
// tombstone) win.
import { supabase } from './supabase.js';
import { pushStamp } from './editStamp.js';
import { isPageStale } from './deviceOwner.js';
import { selectAll } from './selectAll.js';
import { fromRow } from './breaks.js';

async function currentUserId() {
  // Same rule as sync.js: a tab whose data another tab replaced must not write.
  if (isPageStale()) throw new Error('another tab replaced the local data; this tab is reloading');
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  return user.id;
}

export async function upsertBreak({ id, name, startDate, endDate, termId, updatedAt, deletedAt }) {
  const userId = await currentUserId();
  const stamp = pushStamp(updatedAt);
  const { error } = await supabase.from('study_breaks').upsert({
    id,
    user_id: userId,
    name,
    start_date: startDate,
    end_date: endDate,
    term_id: termId || null,
    updated_at: stamp,
    deleted_at: deletedAt ? stamp : null,
  });
  if (error) throw error;
  return id;
}

/** Every break of the user (tombstones included), or null when the table
 *  does not exist yet (the migration is the owner's to apply). */
export async function pullBreaks() {
  const res = await selectAll(supabase, 'study_breaks');
  if (res.error && (res.error.code === '42P01' || res.error.code === 'PGRST205' || /does not exist/i.test(res.error.message || ''))) return null;
  if (res.error) throw res.error;
  return (res.data || []).map(fromRow);
}
