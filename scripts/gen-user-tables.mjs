#!/usr/bin/env node
// limecore#133 — the list of `public` tables that hold a user's rows.
//
// "Export my data" in all three apps reads every such table (limecore#88), and
// each app keeps its own SERVER_TABLES copy. A table added later and missed in
// one copy makes that app's export silently incomplete. This script derives
// the full list once, here, where the migrations live, and writes it to
// supabase/user-tables.json. scripts/check-export-tables.mjs then compares an
// app's SERVER_TABLES with that file. NCC and LimeLog vendor both files.
//
// What counts as a user table: a `public` table with a `user_id` column, or
// whose `id` references auth.users (profiles). It comes from two sources:
//   1. CREATE TABLE / ALTER TABLE ... ADD COLUMN user_id / DROP TABLE / RENAME
//      in supabase/migrations/*.sql, replayed in file order;
//   2. supabase/user-tables.baseline.json, for tables created outside this
//      folder (limecore's history, NCC's migrations). Hand-kept, with the file
//      that created each one.
//
//   node scripts/gen-user-tables.mjs           write supabase/user-tables.json
//   node scripts/gen-user-tables.mjs --check   fail if the committed file is stale
//   node scripts/gen-user-tables.mjs --check --migrations ../limecore/supabase/migrations
//       also replay another migrations folder and report user tables it
//       creates that neither source knows (a local audit of the baseline;
//       limecore is private, so CI cannot do this one).

import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATIONS = join(ROOT, 'supabase', 'migrations');
const BASELINE = join(ROOT, 'supabase', 'user-tables.baseline.json');
const OUT = join(ROOT, 'supabase', 'user-tables.json');

/** SQL with comments and string literals blanked, so neither can fake DDL. */
export function stripSql(sql) {
  let out = '';
  for (let i = 0; i < sql.length; ) {
    const two = sql.slice(i, i + 2);
    if (two === '--') {
      const nl = sql.indexOf('\n', i);
      i = nl < 0 ? sql.length : nl;
    } else if (two === '/*') {
      const end = sql.indexOf('*/', i + 2);
      i = end < 0 ? sql.length : end + 2;
      out += ' ';
    } else if (sql[i] === "'") {
      // '' is an escaped quote inside a literal.
      let j = i + 1;
      while (j < sql.length && !(sql[j] === "'" && sql[j + 1] !== "'")) j += sql[j] === "'" ? 2 : 1;
      out += "''";
      i = j + 1;
    } else if (sql[i] === '$') {
      // Dollar-quoted body ($$ ... $$ or $tag$ ... $tag$): function bodies and
      // DO blocks. DDL inside them is dynamic and not replayed.
      const m = /^\$[A-Za-z_]*\$/.exec(sql.slice(i));
      if (m) {
        const end = sql.indexOf(m[0], i + m[0].length);
        i = end < 0 ? sql.length : end + m[0].length;
        out += ' ';
      } else {
        out += sql[i++];
      }
    } else {
      out += sql[i++];
    }
  }
  return out;
}

const NAME = String.raw`(?:"?(\w+)"?\s*\.\s*)?"?(\w+)"?`;

/** Splits a parenthesised CREATE TABLE body on its top-level commas. */
function splitTop(body) {
  const parts = [];
  let depth = 0, cur = '';
  for (const ch of body) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map((p) => p.trim());
}

function ownerOf(columns) {
  let owner = null;
  for (const col of columns) {
    const m = /^"?(\w+)"?\s+/i.exec(col);
    if (!m) continue;
    const name = m[1].toLowerCase();
    if (['constraint', 'primary', 'unique', 'foreign', 'check', 'exclude', 'like'].includes(name)) continue;
    if (name === 'user_id') return 'user_id';
    if (name === 'id' && /references\s+auth\s*\.\s*users\b/i.test(col)) owner = 'id';
  }
  return owner;
}

/**
 * Replays the DDL of one migration onto `tables` (Map name -> {owner, source}).
 * Only `public` (or unqualified) tables count.
 */
export function applyMigration(tables, sql, source) {
  const s = stripSql(sql);
  const isPublic = (schema) => !schema || schema.toLowerCase() === 'public';
  const re = new RegExp(
    String.raw`create\s+(?:(?:global\s+|local\s+)?(?:temp|temporary|unlogged)\s+)?table\s+(?:if\s+not\s+exists\s+)?${NAME}\s*\(` +
    String.raw`|alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${NAME}\s+([^;]*)` +
    String.raw`|drop\s+table\s+(?:if\s+exists\s+)?([^;]*)`,
    'gi',
  );
  for (let m; (m = re.exec(s)); ) {
    if (m[2] !== undefined) {
      if (/^create\s+(?:global|local|temp|temporary)/i.test(m[0])) continue;
      // Find the matching close paren of the column list.
      let depth = 1, j = re.lastIndex;
      for (; j < s.length && depth; j++) depth += s[j] === '(' ? 1 : s[j] === ')' ? -1 : 0;
      const body = s.slice(re.lastIndex, j - 1);
      re.lastIndex = j;
      if (!isPublic(m[1])) continue;
      const owner = ownerOf(splitTop(body));
      const name = m[2].toLowerCase();
      if (owner) tables.set(name, { owner, source });
      else tables.delete(name);
    } else if (m[4] !== undefined) {
      if (!isPublic(m[3])) continue;
      const name = m[4].toLowerCase();
      const rest = m[5];
      const rename = /^rename\s+to\s+"?(\w+)"?/i.exec(rest.trim());
      if (rename) {
        if (tables.has(name)) {
          tables.set(rename[1].toLowerCase(), tables.get(name));
          tables.delete(name);
        }
        continue;
      }
      if (/\badd\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?"?user_id"?\s/i.test(rest)) {
        tables.set(name, { owner: 'user_id', source });
      } else if (/\bdrop\s+(?:column\s+)?(?:if\s+exists\s+)?"?user_id"?\b/i.test(rest) && tables.get(name)?.owner === 'user_id') {
        tables.delete(name);
      }
    } else if (m[6] !== undefined) {
      for (const item of m[6].replace(/\b(cascade|restrict)\b/gi, '').split(',')) {
        const n = new RegExp(`^\\s*${NAME}\\s*$`).exec(item);
        if (n && isPublic(n[1])) tables.delete(n[2].toLowerCase());
      }
    }
  }
  return tables;
}

export function tablesFromDir(dir, label = basename(dir)) {
  const tables = new Map();
  if (!existsSync(dir)) return tables;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    applyMigration(tables, readFileSync(join(dir, f), 'utf8'), `${label}:${f}`);
  }
  return tables;
}

export function build({ migrationsDir = MIGRATIONS, baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) } = {}) {
  const fromMigrations = tablesFromDir(migrationsDir, 'StudyDesk');
  const all = new Map();
  for (const b of baseline.baseline) all.set(b.table, { owner: b.owner, source: b.createdIn ?? 'baseline' });
  // A migration here wins over the baseline: it is the file a reviewer can open.
  for (const [table, v] of fromMigrations) all.set(table, v);
  const excluded = new Map(baseline.excluded.map((e) => [e.table, e.reason]));
  const unknownExcluded = [...excluded.keys()].filter((t) => !all.has(t));
  if (unknownExcluded.length) throw new Error(`excluded table(s) not in the user-table list: ${unknownExcluded.join(', ')}`);
  const tables = [...all.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([table, v]) => ({
      table,
      owner: v.owner,
      createdIn: v.source,
      ...(excluded.has(table) ? { excluded: excluded.get(table) } : {}),
    }));
  return {
    $comment: 'GENERATED by StudyDesk scripts/gen-user-tables.mjs from supabase/migrations/ and supabase/user-tables.baseline.json (limecore#133). Do not edit; vendored by NCC and LimeLog for scripts/check-export-tables.mjs.',
    version: 1,
    tables,
  };
}

const render = (obj) => JSON.stringify(obj, null, 2) + '\n';

function main(argv) {
  const check = argv.includes('--check');
  const out = render(build());
  const extra = [];
  for (let i = 0; i < argv.length; i++) if (argv[i] === '--migrations') extra.push(argv[++i]);

  let failed = false;
  if (check) {
    const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
    if (current.replace(/\r\n/g, '\n') !== out) {
      console.error('supabase/user-tables.json is out of date. Run: node scripts/gen-user-tables.mjs');
      failed = true;
    } else {
      console.log(`supabase/user-tables.json is current (${JSON.parse(out).tables.length} tables).`);
    }
  } else {
    writeFileSync(OUT, out);
    console.log(`Wrote supabase/user-tables.json (${JSON.parse(out).tables.length} tables).`);
  }

  const known = new Set(JSON.parse(out).tables.map((t) => t.table));
  for (const dir of extra) {
    const missing = [...tablesFromDir(dir).keys()].filter((t) => !known.has(t));
    if (missing.length) {
      console.error(`${dir} creates user table(s) neither source lists: ${missing.join(', ')}. Add them to supabase/user-tables.baseline.json.`);
      failed = true;
    } else {
      console.log(`${dir}: every user table it creates is listed.`);
    }
  }
  if (failed) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
