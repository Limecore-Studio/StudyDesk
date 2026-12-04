// limecore#136 (v1.23) — the user's pending account deletion, if any.
//
// delete-account no longer erases at once: it writes a pending_deletions row
// 7 days out (only the function can write one). RLS lets the user read and
// delete their own row, and deleting it is the cancel. Loaded on demand with
// the banner (features/account/PendingDeletionBanner.jsx).
//
// Read failures count as "nothing pending", on purpose: a missing table (the
// migration not applied yet, or an older project), offline, or an expired
// session must never put a deletion banner in front of someone who has none.
import { supabase } from './supabase.js';

/** The erase date (ISO string) of the user's pending deletion, or null. */
export async function fetchPendingDeletion(userId) {
  if (!userId) return null;
  try {
    const { data, error } = await supabase
      .from('pending_deletions')
      .select('erase_after')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) {
      // PGRST205 / 42P01: the table does not exist yet. Anything else is a
      // transient failure; both mean "show nothing", and only the second is
      // worth a console line.
      if (!/PGRST205|42P01/.test(error.code ?? '')) console.warn('[deletion] check failed:', error.message);
      return null;
    }
    return typeof data?.erase_after === 'string' ? data.erase_after : null;
  } catch (e) {
    console.warn('[deletion] check threw:', e?.message ?? e);
    return null;
  }
}

/**
 * Cancel it: delete the user's own row. Returns true when no row is left
 * afterwards (also when there was none). The re-read is the proof: a delete
 * that RLS filtered out reports no error but removes nothing.
 */
export async function cancelPendingDeletion(userId) {
  if (!userId) return false;
  try {
    const { error } = await supabase.from('pending_deletions').delete().eq('user_id', userId);
    if (error) return false;
    const { data, error: readErr } = await supabase
      .from('pending_deletions')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle();
    return !readErr && !data;
  } catch {
    return false;
  }
}
