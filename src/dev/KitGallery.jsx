// Dev-only gallery of the v1.24 polish kit (open the dev server at /#kit).
// Not in production builds: main.jsx only imports it when import.meta.env.DEV.
// Sample data is invented; never paste real user data here.

import { useCallback, useState } from 'react';
import '../index.css';
import '../styles/forms.css';
import { useShellTier } from '../lib/useShell.js';
import { useConfirm } from '../lib/useConfirm.js';
import { EmptyState, ListDetail, PageHeader, SectionHeader } from '../lib/kit/Layout.jsx';
import { ListRow } from '../lib/kit/Menu.jsx';
import { FormSheet } from '../lib/kit/Overlay.jsx';
import { ChipGroup, Segmented, Stepper, Switch, TextField } from '../lib/kit/Fields.jsx';
import { useKitForm } from '../lib/kit/hooks.js';
import { DateField, PickerField, TimeField } from '../lib/kit/Pickers.jsx';
import i18n from 'i18next';

const COLORS = ['#c0392b', '#d4820a', '#2e7d52', '#1a5c9e', '#6d3fa0', '#b5470b', '#1f7a7a', '#8e3b5c'];
const COURSES = ['Biology', 'Chemistry', 'English', 'Ethics', 'French', 'Geography', 'History', 'Maths', 'Music', 'Philosophy', 'Physics', 'Spanish', 'Art', 'Economics']
  .map((n, i) => ({ value: 'c' + i, label: n, mark: COLORS[i % COLORS.length] }));
const ROWS = [
  { id: 1, course: 'History', note: 'Essay plan', min: 25 },
  { id: 2, course: 'Physics', note: 'Problem set 4', min: 50 },
  { id: 3, course: 'French', note: 'Vocabulary', min: 15 },
];

const validate = (v) => ({
  title: v.title.trim() ? null : 'Enter a title',
  course: v.course ? null : 'Pick a course',
  due: v.due ? null : 'Pick a due date',
});

function Form({ editing, onClose }) {
  const f = useKitForm(editing || { title: '', course: '', due: '', time: '', type: 'homework', weight: 'factor', diff: 3, remind: true }, validate);
  return (
    <FormSheet title={editing ? 'Edit assignment' : 'Add assignment'} submitLabel={editing ? 'Save assignment' : 'Add assignment'}
      dirty={f.dirty} onClose={onClose} onSubmit={() => (f.submit(['title', 'course', 'due']) ? onClose() : false)}
      deleteLabel={editing ? 'Delete assignment' : undefined} onDelete={editing ? onClose : undefined}
      deleteConfirm={{ title: 'Delete this assignment?', message: 'It disappears from Plan and its reminders stop.' }}>
      <TextField label="Title" placeholder="e.g. Essay draft" value={f.values.title} onChange={(v) => f.set('title', v)} onBlur={() => f.blur('title')} error={f.errors.title} />
      <PickerField label="Course" value={f.values.course} options={COURSES} onChange={(v) => f.set('course', v)} onBlur={() => f.blur('course')} error={f.errors.course} />
      <PickerField label="Short list" value="b" options={[{ value: 'a', label: 'One' }, { value: 'b', label: 'Two' }, { value: 'c', label: 'Three' }]} onChange={() => {}} />
      <DateField label="Due" value={f.values.due} onChange={(v) => f.set('due', v)} onBlur={() => f.blur('due')} error={f.errors.due} />
      <TimeField label="Time" value={f.values.time} onChange={(v) => f.set('time', v)} helper="Optional" />
      <ChipGroup label="Type" value={f.values.type} onChange={(v) => f.set('type', v)}
        options={[{ value: 'homework', label: 'Homework' }, { value: 'essay', label: 'Essay' }, { value: 'project', label: 'Project' }, { value: 'reading', label: 'Reading' }]} />
      <ChipGroup multi label="Tags" value={f.values.tags || []} onChange={(v) => f.set('tags', v)}
        options={[{ value: 'a', label: 'Group' }, { value: 'b', label: 'Graded' }, { value: 'c', label: 'Online' }]} />
      <Segmented label="Weight" value={f.values.weight} onChange={(v) => f.set('weight', v)}
        options={[{ value: 'factor', label: 'Factor' }, { value: 'pct', label: '% of course' }, { value: 'points', label: 'Points' }]} />
      <Stepper label="Difficulty" value={f.values.diff} min={1} max={5} onChange={(v) => f.set('diff', v)} helper="1 easy – 5 hard" />
      <Switch label="Remind me" helper="The evening before" checked={f.values.remind} onChange={(v) => f.set('remind', v)} />
    </FormSheet>
  );
}

function setTheme(k) {
  const html = document.documentElement;
  delete html.dataset.theme; delete html.dataset.mode;
  if (k === 'dark' || k === 'black') html.dataset.mode = k;
  else if (k !== 'studio') html.dataset.theme = k;
}
function toggleRtl() {
  const html = document.documentElement;
  html.dir = html.dir === 'rtl' ? 'ltr' : 'rtl';
  void i18n.changeLanguage(html.dir === 'rtl' ? 'ar' : 'en');
}
function toggleZoom() { document.body.style.zoom = document.body.style.zoom ? '' : '1.5'; }

export default function KitGallery() {
  const tier = useShellTier();
  const confirm = useConfirm();
  const [form, setForm] = useState(null);
  const [sel, setSel] = useState(null);
  const [rows, setRows] = useState(ROWS);
  const del = useCallback(async (r) => {
    if (await confirm('It is removed from your log and your weekly hours.', { title: 'Delete this session?', confirmLabel: 'Delete session' })) {
      setRows((x) => x.filter((y) => y.id !== r.id));
    }
  }, [confirm]);
  const list = (
    <div style={{ padding: 16 }}>
      <SectionHeader label="Sessions" addLabel="Add" onAdd={() => setForm({})} />
      {rows.map((r) => (
        <ListRow key={r.id} label={r.course} onEdit={() => setSel(r)} onDelete={() => del(r)} deleteLabel="Delete session…">
          <span style={{ flex: 1 }}><b>{r.course}</b><br /><span style={{ color: 'var(--muted)' }}>{r.note}</span></span>
          <span style={{ fontFamily: 'var(--font-mono)' }}>{r.min} min</span>
        </ListRow>
      ))}
      <SectionHeader label="Exams" addLabel="Add" onAdd={() => setForm({})} />
      <EmptyState icon="calendar" text="Exams with a date go here." actionLabel="Add exam" onAction={() => setForm({})} />
      <SectionHeader label="Loading" />
      <EmptyState loading />
    </div>
  );
  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', color: 'var(--text)' }}>
      <PageHeader title={sel ? sel.course : 'Kit gallery'} date="Fri 11 Dec" back={sel ? { onClick: () => setSel(null) } : undefined}
        primary={tier !== 'phone' ? { label: 'Add assignment', onClick: () => setForm({}) } : undefined}
        more={[{ label: 'Edit course', onSelect: () => setForm({ title: 'Essay', course: 'c6', due: '2026-12-18', type: 'essay', weight: 'factor', diff: 2, remind: false }) }, { label: 'Delete course…', danger: true, onSelect: () => confirm('All its assignments go too.', { title: 'Delete this course?', confirmLabel: 'Delete course' }) }]} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '8px 16px' }}>
        {['studio', 'dark', 'black', 'stacks', 'slate'].map((k) => <button key={k} className="kit-chip" onClick={() => setTheme(k)}>{k}</button>)}
        <button className="kit-chip" onClick={toggleRtl}>RTL</button>
        <button className="kit-chip" onClick={toggleZoom}>150 %</button>
      </div>
      <div style={{ height: 'calc(100vh - 140px)' }}>
        <ListDetail tier={tier} list={list}
          detail={sel && <div><h2 style={{ fontFamily: 'var(--font-display)' }}>{sel.course}</h2><p>{sel.note}</p></div>}
          empty={<EmptyState icon="search" text="Pick a session to see it here." />} />
      </div>
      {form && <Form editing={form.title ? form : null} onClose={() => setForm(null)} />}
    </div>
  );
}
