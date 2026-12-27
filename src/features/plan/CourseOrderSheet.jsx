// StudyDesk#568 — put the courses in your own order. Buttons rather than
// dragging: they work the same by touch, keyboard and screen reader, and a
// drag inside a scrolling sheet fights the scroll.
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormSheet } from '../../lib/kit/Overlay.jsx';
import { Icon } from '../../lib/kit/icons.jsx';
import '../../i18n/planFormStrings.js';

/** `courses`: the active ones, in today's order. `onSave` gets them in the new one. */
export default function CourseOrderSheet({ courses, onSave, onClose }) {
  const { t } = useTranslation();
  const [list, setList] = useState(courses);
  const [said, setSaid] = useState('');
  // Moving a row in the DOM can drop the focus from the button just pressed.
  const pressed = useRef(null);
  useLayoutEffect(() => { pressed.current?.focus(); }, [list]);

  const move = (i, d) => (e) => {
    pressed.current = e.currentTarget;
    const to = i + d;
    if (to < 0 || to >= list.length) return;
    const next = [...list];
    [next[i], next[to]] = [next[to], next[i]];
    setList(next);
    setSaid(t('pf.movedTo', { name: list[i].name, n: to + 1, total: list.length }));
  };
  const button = (c, i, d) => {
    // aria-disabled, not disabled: a row reaching the end keeps the focus.
    const end = i + d < 0 || i + d >= list.length;
    return (
      <button type="button" className={`kit-ic-btn course-order-${d < 0 ? 'up' : 'down'}`} aria-disabled={end}
        aria-label={t(d < 0 ? 'pf.moveUp' : 'pf.moveDown', { name: c.name })} onClick={move(i, d)}>
        <Icon name="chevDown" />
      </button>
    );
  };

  return (
    <FormSheet title={t('av.chrome.courseOrder')} submitLabel={t('common.save')}
      dirty={list.some((c, i) => c.id !== courses[i].id)} onClose={onClose} onSubmit={() => onSave(list)}>
      <ol className="course-order">
        {list.map((c, i) => (
          <li key={c.id}>
            <span className="course-pip" style={{ background: c.color }} aria-hidden="true" />
            <span className="course-order-name" dir="auto">{c.name}</span>
            {button(c, i, -1)}
            {button(c, i, 1)}
          </li>
        ))}
      </ol>
      <span className="kit-sr" role="status">{said}</span>
    </FormSheet>
  );
}
