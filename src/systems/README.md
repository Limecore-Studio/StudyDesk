# School systems

One JSON file per system in `definitions/`. The app reads the folder at build
time (`index.js`), so **adding a system is a data change**: drop a file in,
and it shows up in onboarding and in Settings → Grades. `systems.test.js`
validates every file.

A definition holds:

- `id`, `version` (bump when a rule changes), `order` (position in the lists), `name`, `regions` (ISO country
  codes), `checkedOn` (the day its rules were last checked against the sources).
- `scale`: `{ mode, custom }`, the same shape the app stores for a grade scale
  (`mode` is `ib`, `us` or `custom`; `custom` is `{ min, max, passMark,
  direction, name, steps?, report? }`). Choosing a system sets the scale.
- `kinds`: `{ ids, defaultWeights }`, which kinds of grades the system offers
  (ids from `lib/courseAverage.js`, translated as `sys.kind.<id>`) and default
  weights **only if an official rule sets them** (else `null`).
- `diploma`: the final-diploma calculator (StudyDesk#413); `null` until then.
- `verification`: per block, `official`, `secondary` or `convention`.
  - `official`: read in the official document, cited in `sources`. A block may be named for a part of a system
    (IB has `structure`, read in the general regulations, next to `scale` and `diploma`).
  - `secondary`: only confirmed by non-official pages; check it by hand
    before relying on it.
  - `convention`: no official rule exists; say what it rests on in
    `conventionNotes.<block>`.
- `sources`: for each, `title`, `publisher`, `edition` (which version of the
  document), `url` (https; `null` only with a `note` saying why, e.g. a copy the owner saved), `covers`, optionally `sections` and `note`.

Never put a rule in a definition that cannot be traced to a source or marked
as a convention.

## The final-result calculator (StudyDesk#413)

`diploma` in a definition is `{ engine, params }`. The engine is the arithmetic
in `diploma/` (`dia900`, `ib45`, `gpa`, `tariff`); `params` are the rules as
data. A system with one of those kinds of calculator needs a JSON file only;
a new kind needs one engine file, its form in `features/systems/DiplomaSheet.jsx`
and its strings in `i18n/diplomaStrings.json`. `validateSystem` checks the block
and requires `verification.diploma` (and, unless it is a convention, a source
whose `covers` includes `diploma`). What the student types is kept on the device
only (`lib/diplomaStore.js`).
