// StudyDesk#352 — official GPA figures on the server (public.gpa_official).
// Loaded on demand: by GPA history and by the outbox when it drains a write.
// Nothing here is in the startup bundle.
//
// The id is derived from the account and the term (lib/gpaOfficial.js), so the
// write is an upsert of one row and the newer write wins (set_updated_at).
// Until the migration is applied there is no table: a pull returns null and
// the figures stay on the device; a queued write fails and retries.

import { supabase } from './supabase.js';
import { pushStamp } from './editStamp.js';
import { isPageStale } from './deviceOwner.js';
import { selectAll } from './selectAll.js';
import { officialId, fromRow } from './gpaOfficial.js';

async function currentUserId() {
  // Same rule as sync.js: a tab whose data another tab replaced must not write.
  if (isPageStale()) throw new Error('another tab replaced the local data; this tab is reloading');
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  return user.id;
}

export async function upsertOfficial({ scope, schoolYear, period, value, gradeMode, inCumulative, updatedAt }) {
  const userId = await currentUserId();
  const id = await officialId(userId, scope, schoolYear, period);
  const { error } = await supabase.from('gpa_official').upsert({
    id,
    user_id: userId,
    scope,
    school_year: schoolYear || '',
    period: scope === 'year' ? '' : (period || ''),
    official_gpa: value ?? null,
    grade_mode: gradeMode || 'ib',
    in_cumulative: inCumulative !== false,
    updated_at: pushStamp(updatedAt),
  });
  if (error) throw error;
  return id;
}

/** Every figure of the user, or null when the table does not exist yet. */
export async function pullOfficial() {
  const res = await selectAll(supabase, 'gpa_official');
  if (res.error && (res.error.code === '42P01' || res.error.code === 'PGRST205' || /does not exist/i.test(res.error.message || ''))) return null;
  if (res.error) throw res.error;
  return (res.data || []).map(fromRow);
}
