// StudyDesk#602: the row that switches between the views of a page (Plan, Grades,
// Timer, Timetable, the calendar). Looks and moves like kit/Fields' Segmented, but
// it is a tab list, and its styles are in styles/forms.css: App draws it at startup.
//   options: [[id, label], ...]
export default function SubTabs({ label, options, value, onChange, small }) {
  const at = options.findIndex(([id]) => id === value);
  return (
    <div className={'sub-tabs' + (small ? ' sub-tabs--small' : options.length > 3 ? ' sub-tabs--four' : '')} role="tablist" aria-label={label} style={{ '--n': options.length, '--at': at }}>
      {at >= 0 && <span className="sub-tabs-fill" aria-hidden="true" />}
      {options.map(([id, text]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)}>{text}</button>
      ))}
    </div>
  );
}
