import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyMigration, stripSql, build } from '../scripts/gen-user-tables.mjs';
import { exportTables, compare } from '../scripts/check-export-tables.mjs';

// limecore#133 — the export must cover every user table in the migrations.

const replay = (...sqls) => {
  const t = new Map();
  sqls.forEach((s, i) => applyMigration(t, s, `m${i}`));
  return Object.fromEntries([...t].map(([k, v]) => [k, v.owner]));
};

describe('gen-user-tables: migration replay', () => {
  it('finds user_id tables and id-references-auth tables, in public only', () => {
    expect(replay(`
      create table if not exists public.a (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
      create table b (id uuid primary key references auth.users (id), name text);
      create table public.c (id uuid primary key, note text, constraint c_chk check (note <> ''));
      create table private.d (user_id uuid);
    `)).toEqual({ a: 'user_id', b: 'id' });
  });

  it('follows add column, rename and drop across files', () => {
    expect(replay(
      'create table public.x (id uuid); create table public.y (user_id uuid);',
      'alter table public.x add column if not exists user_id uuid; alter table only public.y rename to z;',
      'drop table if exists public.z cascade;',
    )).toEqual({ x: 'user_id' });
  });

  it('ignores DDL in comments, strings and function bodies', () => {
    const sql = `-- create table public.c1 (user_id uuid);
      /* create table public.c2 (user_id uuid); */
      select 'create table public.c3 (user_id uuid)';
      do $$ begin execute 'x'; create table public.c4 (user_id uuid); end $$;`;
    expect(replay(sql)).toEqual({});
    expect(stripSql("a 'it''s' b")).toBe("a '' b");
  });

  it('the committed user-tables.json matches the migrations (run npm run gen:user-tables)', () => {
    const committed = JSON.parse(readFileSync('supabase/user-tables.json', 'utf8'));
    expect(committed).toEqual(build());
  });
});

describe('check-export-tables', () => {
  const src = `
    const X = 1;
    export const SERVER_TABLES: readonly T[] = [
      // { table: 'commented_out' },
      { table: 'profiles', owner: 'id' },
      { table: 'subjects' },
      { table: "audit_log", owner: 'none' },
    ];
    const other = [{ table: 'not_in_list' }];`;

  it('reads the table names from the SERVER_TABLES literal only', () => {
    expect(exportTables(src)).toEqual(['profiles', 'subjects', 'audit_log']);
  });

  it('reports missing, excluded and duplicate tables', () => {
    const user = { tables: [
      { table: 'profiles' }, { table: 'subjects' }, { table: 'grades' },
      { table: 'rate_limits', excluded: 'deny-all' },
    ] };
    expect(compare(['profiles', 'subjects', 'subjects', 'rate_limits', 'audit_log'], user)).toEqual({
      missing: ['grades'], excluded: ['rate_limits'], duplicates: ['subjects'], extra: ['audit_log'],
    });
  });

  it("StudyDesk's own export covers every user table", () => {
    const listed = exportTables(readFileSync('src/lib/dataRights.js', 'utf8'));
    const user = JSON.parse(readFileSync('supabase/user-tables.json', 'utf8'));
    const { missing, excluded, duplicates } = compare(listed, user);
    expect({ missing, excluded, duplicates }).toEqual({ missing: [], excluded: [], duplicates: [] });
  });
});
