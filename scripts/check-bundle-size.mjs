#!/usr/bin/env node
// Fail the build when the JavaScript a cold start has to load grows past its
// budget.
//
// Run manually:  npm run build && npm run check:bundle-size
// Run in CI:     after the build gate.
//
// Why this exists. Every launch downloads, parses and runs the startup chunks
// before the first screen can render, and on a low-end Android WebView that is
// most of the cold start. v1.17 (limecore#13, #18) cut them by moving the
// languages and every screen a launch does not open on into their own chunks.
// Nothing stops a later change from undoing that with one static import of a
// lazy screen or a heavy library, and the build gives no sign when it happens.
//
// What is measured. The scripts `dist/index.html` loads before anything else:
// its module entry and the chunks Vite modulepreloads for it, as on-disk bytes
// (the limecore#13 method, so the numbers match the release notes). Lazy
// chunks are not counted; they load when used.
//
// The budget only goes down. When a change shrinks startup, lower it in the
// same PR. Raising it is a decision to make on purpose, in a PR that says why.
import { readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// v1.22 release: set back to the measured size, as the owner decided
// (2026-11-19). During the v1.22 build it was 665 KiB, measured + 20 KiB of
// headroom for fixes; the v1.22 release build measures 659.2 KiB (675,060 B).
// Rounded up to the next whole KiB.
// v1.23 build (StudyDesk#333): raised to 662 KiB, as the owner approved on
// 2026-12-04 ("Approve 662 KiB"), for #328 + #329's new strings.
// v1.23 release: set back to the measured release size, 660.38 KiB
// (676,232 B), rounded up to the next 0.1 KiB as the lead asked for v1.23
// (v1.22 rounded to the whole KiB).
// StudyDesk#341 (i18n pass): StorageAlert went lazy, so startup fell to
// 659.69 KiB (675,525 B) even with the per-language units; lowered to that,
// rounded up to the next 0.1 KiB.
// v1.24 polish (#378 review): owner-approved 2026-12-12 (Android Back layer
// stack), limecore registry. Startup before 675,463 B, after 675,566 B
// (+103 B); budget = measured + the 69 B headroom = 675,635 B = 659.80 KiB.
// A raise of its own, not part of the 2 KB header/dialog allowance.
// v1.24 polish (#381, PR #390): owner-approved 2026-12-12 (kit menu fix and
// the assignment/exam forms on the kit), limecore registry. Startup before
// 675,566 B, after 675,586 B (+20 B); budget = measured + 69 B = 675,655 B,
// written as 659.82 KiB (675,655.7 B).
// v1.24 (#389): owner-approved 2026-12-12 (exam time, 1-5 difficulty and an
// editable study start), limecore registry. Startup before 675,586 B, after
// 675,826 B (+240 B); budget = measured + 69 B = 675,895 B, written as
// 660.06 KiB (675,901 B: the next 0.01 KiB up).
// v1.24 polish (#381, shared page header B1): owner-approved 2026-12-11,
// limecore registry. The header may raise the budget by up to 2 KB (2,048 B),
// together with the B4 confirm dialog. Measured 676,477 B with the header,
// plus the 8 B of headroom before it: 676,485 B = 660.63 KiB (+952 B).
// v1.24 merge round (2026-12-17): with the header on top of develop, startup
// measured 674,513 B, under the #389 budget, so the header's 952 B raise is
// not needed and the budget stays at 660.06 KiB (675,901 B).
const BUDGET_KIB = 660.06;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');

let html;
try {
  html = readFileSync(join(DIST, 'index.html'), 'utf8');
} catch {
  console.error('check:bundle-size: dist/index.html not found. Run `npm run build` first.');
  process.exit(1);
}

const tags = html.match(/<(script|link)\b[^>]*>/g) ?? [];
const files = [];
for (const tag of tags) {
  const isEntry = /^<script\b/.test(tag) && /type="module"/.test(tag);
  const isPreload = /^<link\b/.test(tag) && /rel="modulepreload"/.test(tag);
  if (!isEntry && !isPreload) continue;
  const ref = (tag.match(/\b(?:src|href)="([^"]+)"/) ?? [])[1];
  if (!ref || /^[a-z]+:/i.test(ref)) continue;
  files.push(ref.replace(/^\.?\//, ''));
}

if (files.length === 0) {
  console.error('check:bundle-size: no module scripts found in dist/index.html.');
  process.exit(1);
}

let total = 0;
for (const f of files) {
  const bytes = statSync(join(DIST, f)).size;
  total += bytes;
  console.log(`  ${f}  ${bytes} B`);
}
const kib = total / 1024;
const line = `startup JS ${total} B = ${kib.toFixed(1)} KiB, budget ${BUDGET_KIB} KiB`;
if (kib > BUDGET_KIB) {
  console.error(`check:bundle-size FAILED: ${line}.`);
  console.error('Something that used to load on demand is now in a startup chunk. Look for a new');
  console.error('static import of a lazy screen, view or language, or a heavy library imported');
  console.error('from code that runs at startup.');
  process.exit(1);
}
console.log(`check:bundle-size passed: ${line}.`);
