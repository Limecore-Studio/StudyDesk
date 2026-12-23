// StudyDesk#528 (SD-5) — the tick on an assignment, exam, Next Up row or topic:
// a real checkbox button (Tab reaches it, Space toggles it, a screen reader
// hears the title and whether it is ticked), drawn at 22px with a 48px target.
// Its styles are in styles/forms.css.
import { Icon } from './kit/icons.jsx';

export function Tick({ checked, label, onChange }) {
  return (
    <button type="button" className="tick" role="checkbox" aria-checked={Boolean(checked)} aria-label={label}
      onClick={(e) => { e.stopPropagation(); onChange(); }}>
      <Icon name="check" size={16} />
    </button>
  );
}
