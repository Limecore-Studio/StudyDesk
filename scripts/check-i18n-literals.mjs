// StudyDesk#341 — fail when a view shows hardcoded English.
//
// Scans every .jsx under src/features (and the shared UI in src/lib/*.jsx and
// src/App.jsx) for user-visible text that bypasses t():
//   - JSX text with a word in it ("Save", "No exams yet");
//   - string literals in the attributes a user sees or hears: placeholder,
//     title, alt, aria-label, aria-description, label;
//   - string literals passed to toast/alert/confirm-style calls.
// Also flagged: an English unit glued to a number ({n}h, `${m}m`, `${b} KB`),
// which lib/units.js formats per language instead. And (StudyDesk#376) a
// stored YYYY-MM-DD date shown as it is, instead of through lib/dates.js.
// Brand names, units the app never translates, and symbols are allowed (ALLOW
// below). A line can opt out with `// i18n-ok: <reason>` on it or the line
// above, for text that genuinely is not language (a sample formula, a code).
//
// Usage: node scripts/check-i18n-literals.mjs [--list]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as espree from 'espree';

const ROOT = join(import.meta.dirname, '..');
const DIRS = ['src/features', 'src/lib', 'src/app'];
const EXTRA = ['src/App.jsx'];

const ATTRS = new Set(['placeholder', 'title', 'alt', 'aria-label', 'aria-description', 'aria-roledescription', 'label']);
const UNIT = /^(h|m|s|min|mins|hrs?|d|wk|kB|KB|MB)(?![\p{L}])/u;
const PROPS = new Set(['label', 'title', 'text', 'placeholder', 'message', 'msg', 'desc', 'description', 'hint', 'empty', 'subtitle', 'body', 'cta', 'ariaLabel', 'tooltip', 'heading', 'caption']);
const CALLS = new Set(['toast', 'showToast', 'alert', 'confirm', 'prompt', 'notify', 'setToast', 'setError', 'setMsg', 'setStatus', 'pushToast', 'showFlash', 'flash', 'setFlash', 'setErr', 'setInfo']);
// Words that are the same in every language this app ships, or are names.
const ALLOW = /^(Study[Dd]esk|Limecore|LimeLog|NCC|Nexus|Supabase|Google|GitHub|F-Droid|Android|iOS|Windows|macOS|Linux|PDF|CSV|JSON|ICS|URL|ID|OK|AI|GPA|Ko-fi|Gemini|Claude|Lock In|Pomodoro|IB|AP|ECTS|Wi-Fi|e\.g\.|vs\.?|[A-Z]{1,3}\d*|\d+\s*(h|m|s|min|%|px|KB|MB))$/;

function files() {
  const out = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.jsx?$/.test(n) && !/\.test\.jsx?$/.test(n)) out.push(p);
    }
  };
  for (const d of DIRS) walk(join(ROOT, d));
  for (const f of EXTRA) out.push(join(ROOT, f));
  return out;
}

const hasWord = (s) => /\p{L}{2,}/u.test(s);
const isLanguage = (raw) => {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (!s || !hasWord(s)) return false;
  if (ALLOW.test(s)) return false;
  // A URL, a domain, a package id or a path: one token with a dot or slash.
  if (!/\s/.test(s) && /[./:]/.test(s) && !/[.!?…:]$/.test(s.replace(/…$/, ''))) return false;
  if (/^https?:\/\//.test(s)) return false;
  return true;
};

function scan(path) {
  const src = readFileSync(path, 'utf8');
  const lines = src.split('\n');
  const optOut = (line) => /i18n-ok/.test(lines[line - 1] || '') || /i18n-ok/.test(lines[line - 2] || '');
  let ast;
  try {
    ast = espree.parse(src, { ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true }, loc: true });
  } catch (e) {
    return [{ line: e.lineNumber || 0, text: `parse error: ${e.message}` }];
  }
  const hits = [];
  const add = (node, text) => { if (!optOut(node.loc.start.line)) hits.push({ line: node.loc.start.line, text: text.replace(/\s+/g, ' ').trim() }); };
  // The strings an expression can evaluate to: `a ? 'Yes' : 'No'`,
  // `x || 'None'`, `${n} days`. Calls (t(), format()) are not followed.
  const results = (n, out = []) => {
    if (!n) return out;
    if (n.type === 'Literal' && typeof n.value === 'string') out.push(n.value);
    else if (n.type === 'TemplateLiteral') out.push(n.quasis.map((q) => q.value.cooked).join(' '));
    else if (n.type === 'ConditionalExpression') { results(n.consequent, out); results(n.alternate, out); }
    else if (n.type === 'LogicalExpression') { if (n.operator !== '&&') results(n.left, out); results(n.right, out); }
    else if (n.type === 'BinaryExpression' && n.operator === '+') { results(n.left, out); results(n.right, out); }
    return out;
  };
  const lit = (n) => { const r = results(n).filter(isLanguage); return r.length ? r.join(' | ') : null; };
  // StudyDesk#376 — a stored date rendered as it is ("2026-11-27"). Dates live
  // as ISO strings (YYYY-MM-DD); on screen they go through lib/dates.js
  // (fmtDate, fmtDateFull, fmtDateRange). Flags a date-named field shown as
  // JSX text or inside a visible attribute, directly or via ?:, ||, ?? or a
  // template; a call (fmtDate(x.date)) is not followed, so it passes.
  const DATEISH = /^(date|from|to|startsOn|endsOn)$|Date$/;
  const rawDate = (n) => {
    if (!n) return null;
    if (n.type === 'MemberExpression' && !n.computed && DATEISH.test(n.property?.name || '')) return n.property.name;
    if (n.type === 'ConditionalExpression') return rawDate(n.consequent) || rawDate(n.alternate);
    if (n.type === 'LogicalExpression') return (n.operator !== '&&' && rawDate(n.left)) || rawDate(n.right);
    if (n.type === 'BinaryExpression' && n.operator === '+') return rawDate(n.left) || rawDate(n.right);
    if (n.type === 'TemplateLiteral') { for (const e of n.expressions) { const r = rawDate(e); if (r) return r; } }
    return null;
  };
  const visit = (node, parent) => {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'JSXText' && isLanguage(node.value)) add(node, node.value);
    // An English unit glued to a number: {n}h, `${m}m`. Use lib/units.js.
    if (node.type === 'JSXText' && UNIT.test(node.value) && parent?.children) {
      const i = parent.children.indexOf(node);
      if (parent.children[i - 1]?.type === 'JSXExpressionContainer') add(node, `unit "${node.value.trim()}" after a number (use lib/units.js)`);
    }
    if (node.type === 'TemplateLiteral' && node.quasis.slice(1).some((q) => UNIT.test(q.value.cooked))) {
      add(node, `unit in \`${node.quasis.map((q) => q.value.cooked).join('${…}')}\` (use lib/units.js)`);
    }
    if (node.type === 'JSXExpressionContainer' && (parent?.type === 'JSXElement' || parent?.type === 'JSXFragment')) {
      const s = lit(node.expression);
      if (s != null && isLanguage(s)) add(node, s);
    }
    if (node.type === 'JSXExpressionContainer' && (parent?.type === 'JSXElement' || parent?.type === 'JSXFragment')) {
      const d = rawDate(node.expression);
      if (d) add(node, `raw date .${d} shown as text (format it with lib/dates.js)`);
    }
    if (node.type === 'JSXAttribute' && ATTRS.has(node.name?.name) && node.value?.type === 'JSXExpressionContainer') {
      const d = rawDate(node.value.expression);
      if (d) add(node, `raw date .${d} in ${node.name.name} (format it with lib/dates.js)`);
    }
    if (node.type === 'JSXAttribute' && ATTRS.has(node.name?.name)) {
      const v = node.value?.type === 'JSXExpressionContainer' ? node.value.expression : node.value;
      const s = lit(v);
      if (s != null && isLanguage(s)) add(node, `${node.name.name}="${s}"`);
    }
    // Copy kept in objects and rendered later: { label: 'Exams' }.
    if (node.type === 'Property' && !node.computed && PROPS.has(node.key?.name ?? node.key?.value)) {
      const s = lit(node.value);
      if (s != null && isLanguage(s) && /^[A-Z]/.test(s.trim())) add(node, `${node.key.name ?? node.key.value}: "${s}"`);
    }
    if (node.type === 'CallExpression') {
      const callee = node.callee.type === 'Identifier' ? node.callee.name
        : node.callee.type === 'MemberExpression' ? node.callee.property?.name : null;
      if (CALLS.has(callee)) {
        const s = lit(node.arguments[0]);
        if (s != null && /\s/.test(s.trim())) add(node, `${callee}("${s}")`);
      }
    }
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'range' || k === 'parent') continue;
      const v = node[k];
      if (Array.isArray(v)) v.forEach((c) => visit(c, node));
      else if (v && typeof v.type === 'string') visit(v, node);
    }
  };
  visit(ast, null);
  return hits;
}

let total = 0;
for (const f of files()) {
  const hits = scan(f);
  if (!hits.length) continue;
  total += hits.length;
  for (const h of hits) console.log(`${relative(ROOT, f)}:${h.line}  ${h.text}`);
}
if (total) {
  console.error(`\ncheck:i18n-literals: ${total} hardcoded user-visible string(s). Move them to the i18n catalogue (t()), or mark a line that is not language with // i18n-ok: <reason>.`);
  process.exit(1);
}
console.log('check:i18n-literals passed: no hardcoded user-visible strings.');
