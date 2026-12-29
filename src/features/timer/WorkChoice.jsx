import { useTranslation } from 'react-i18next';
import '../../i18n/workStrings.js';
import { WORK } from '../../lib/sessionActivity.js';
import { Segmented } from '../../lib/kit/Fields.jsx';

/** StudyDesk#415 — whether a session is study or work. `value` and `onChange`
 *  carry the session's `activity`: null or 'work'. */
export default function WorkChoice({ value, onChange, hint = true }) {
  const { t } = useTranslation();
  return (
    <>
      <Segmented
        label={t('wk.label')}
        value={value === WORK ? WORK : 'study'}
        options={[{ value: 'study', label: t('wk.study') }, { value: WORK, label: t('wk.work') }]}
        onChange={(v) => onChange(v === WORK ? WORK : null)}
      />
      {hint && value === WORK && <p className="kit-helper" role="status" style={{ marginTop: 6 }}>{t('wk.hint')}</p>}
    </>
  );
}

const tag = {
  flexShrink: 0, padding: '1px 6px', borderRadius: 4, border: '1px solid var(--border2)',
  fontSize: 11, color: 'var(--muted)', whiteSpace: 'nowrap',
};

/** The small "Work" mark beside a session. */
export function WorkTag() {
  const { t } = useTranslation();
  return <span style={tag}>{t('wk.work')}</span>;
}
