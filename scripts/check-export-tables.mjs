#!/usr/bin/env node
// limecore#133 — "Export my data" must read every table that holds the user's
// rows. Compares an app's SERVER_TABLES with supabase/user-tables.json (made by
// StudyDesk's scripts/gen-user-tables.mjs from the migrations) and fails when a
// user table is missing from the export, or an excluded one is in it.
//
// Self-contained on purpose (Node built-ins only, no app imports), so NCC and
// LimeLog can copy this file and the JSON as they are:
//
//   node scripts/check-export-tables.mjs                              StudyDesk defaults
//   node scripts/check-export-tables.mjs --export src/lib/dataRights.ts --tables supabase/user-tables.json
//   node scripts/check-export-tables.mjs --export src/lib/dataRights.ts \
//     --tables https://raw.githubusercontent.com/Limecore-Studio/StudyDesk/develop/supabase/user-tables.json
//
// The URL form checks against StudyDesk's current list instead of a vendored
// copy, so a table StudyDesk adds fails the other apps' CI too. The vendored
// form keeps CI offline. Pick one per app.
//
// The export list is read as text, not imported: dataRights pulls in the
// Supabase client and Capacitor. It takes every `table: '<name>'` inside the
// `SERVER_TABLES = [ ... ];` literal, which is the shape all three apps use.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Table names in the SERVER_TABLES array literal of a source file. */
export function exportTables(source) {
  const start = source.search(/\bSERVER_TABLES\b[^=]*=\s*\[/);
  if (start < 0) throw new Error('no `SERVER_TABLES = [` in the export file');
  const open = source.indexOf('[', source.indexOf('=', start));
  let depth = 0, end = open;
  for (; end < source.length; end++) {
    if (source[end] === '[') depth++;
    else if (source[end] === ']' && --depth === 0) break;
  }
  const body = source.slice(open, end).replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...body.matchAll(/\btable\s*:\s*['"`](\w+)['"`]/g)].map((m) => m[1]);
}

/** Problems with an export list against the generated user-table list. */
export function compare(listed, userTables) {
  const listedSet = new Set(listed);
  const byName = new Map(userTables.tables.map((t) => [t.table, t]));
  const missing = userTables.tables.filter((t) => !t.excluded && !listedSet.has(t.table)).map((t) => t.table);
  const excluded = listed.filter((t) => byName.get(t)?.excluded);
  const duplicates = listed.filter((t, i) => listed.indexOf(t) !== i);
  // Not an error: audit_log is exported (owner 'none') without a user_id column.
  const extra = listed.filter((t) => !byName.has(t));
  return { missing, excluded, duplicates, extra };
}

async function loadTables(src) {
  if (/^https:\/\//.test(src)) {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`${src}: HTTP ${res.status}`);
    return res.json();
  }
  return JSON.parse(readFileSync(resolve(src), 'utf8'));
}

async function main(argv) {
  const arg = (name, def) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : def;
  };
  const exportFile = arg('--export', 'src/lib/dataRights.js');
  const tablesSrc = arg('--tables', 'supabase/user-tables.json');

  const listed = exportTables(readFileSync(resolve(exportFile), 'utf8'));
  const userTables = await loadTables(tablesSrc);
  const { missing, excluded, duplicates, extra } = compare(listed, userTables);

  for (const t of extra) console.log(`note: ${t} is exported but has no user_id column in ${tablesSrc} (fine if RLS alone scopes it).`);
  const errors = [];
  if (missing.length) errors.push(`${exportFile} SERVER_TABLES is missing user table(s): ${missing.join(', ')}. Add them, or list them under "excluded" with a reason in StudyDesk's supabase/user-tables.baseline.json.`);
  if (excluded.length) errors.push(`${exportFile} SERVER_TABLES lists excluded table(s): ${excluded.join(', ')}. See the reason in ${tablesSrc}.`);
  if (duplicates.length) errors.push(`${exportFile} SERVER_TABLES lists table(s) twice: ${[...new Set(duplicates)].join(', ')}.`);
  if (errors.length) {
    for (const e of errors) console.error(`✗ ${e}`);
    process.exit(1);
  }
  const counted = userTables.tables.filter((t) => !t.excluded).length;
  console.log(`✓ Export covers all ${counted} user tables (${listed.length} listed, ${userTables.tables.length - counted} excluded with a reason).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`✗ ${e.message}`);
    process.exit(1);
  });
}
