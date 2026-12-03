# R7 repository gate recovery

## 2026-09-11 — formatting and static checks

The inherited formatting failure contained 273 files. Five generated image
receipt/plan files under `output/` were excluded from source formatting to preserve
their evidence bytes. `output/**` is now excluded by `.oxfmtrc.json`; code,
schemas, tests, templates and published documentation remain checked. This does
not exclude R7 tests or treat cancelled character acceptance as passed.

The other 268 files were formatted mechanically with the configured formatter.
Their exact prior contents are retained under
`artifacts/r7-format-before-5a53b9e9dbe248edbbb0a2626c2fbf67/`.
The initial all-files command exceeded Windows command-line length and made no
formatting changes; batches of 30 completed successfully. User edits were not
reset, deleted or replaced by a checkout.

Formatting exposed brittle text checks for whitespace/quote choices in the R6
and R7 board checks. They now accept formatting differences while retaining the
same required expressions, labels, history and published-document comparisons.

The next lint stage exposed existing errors that were repaired:

- The board's inexpensive summary is computed directly rather than memoized with
  an incomplete dependency list.
- Directional-light editor React keys explicitly stringify the component ID,
  matching the existing component ID prop conversion.
- Three standalone Electron scripts await their ready-handler promise. The two
  historical image scripts were not executed and no provider request was made.

Formatting, full lint, TypeScript, R6/R7 document checks and the P42 continuous
mesh/sweep source checks pass. The required `npm run check` reached P15 after
passing environment/licenses, lock consistency, Codex protocol, UI contract,
formatting, lint, types and P14 runtime/rebaseline. P15 then failed to start its
GPU child in the sandbox (`-1073741515`); the unchanged desktop test passed in the
normal desktop context. Remaining gates are resumed from P15 rather than rerunning
the already-passed P14 probes. Their final outcome must be recorded separately;
this checkpoint is not an all-gates pass or R7 acceptance.

The original Sites project was rechecked and still returns `NOT_FOUND`. Its ID
was preserved; no replacement site or public release was created.

## Remaining gate results

The resumed chain exited zero: P15 shell/real UI, P16 editor, P17 authoring,
P18 runtime, P19 capabilities, P21 enablers and P20 release/installed Studio.
Player tests: 39 passed, 4 ignored (not passed). Three existing examples completed
100 deterministic runs each, standalone verification and native window smoke.
The GPU frame/rotation gate passed separately. The portable Studio package passed
clean/updated installation, extracted-archive execution, user-data preservation
and uninstall checks. The archive SHA-256 was
`bef337a8b053a2fe19cfdc204c6940e8dcd152a56ff05ff8a002ecd32d69e462`.

This proves the required repository checks in two execution contexts, not that
the original single `npm run check` returned zero. It also does not prove the R7
Copilot project or a second physical machine. No public release was made. Later
board/evidence-only edits use their own document/type/build checks rather than
restarting these runtime gates.

Board synchronization: P42-03 is now closed (3/25 product items). R6/R7 document
consistency, types, lint and formatting pass after that update. The Sites build
helper failed to resolve its npm launcher on this Windows setup; the unchanged
project-native `npm run build` succeeded. Hosting remains unavailable because the
existing Site lookup returns NOT_FOUND. No deployment success is claimed.
