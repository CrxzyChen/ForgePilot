# N07 static module dependency admission

Identity: `engine-static-module-import-admission/1`, frozen 2026-10-17.

Failure: `artifacts/engine-functional/N07/content-admission/run-Zr2OPq/result.json`
case `guest-module-admission-rejects-unavailable-import-before-running-world`.
Inputs are preserved in `artifacts/engine-product/N07/static-import-before/`.
The compiler emits a static `./unavailable` import and session open succeeds.
The guest loader deliberately instantiates modules during authoritative ticks;
opening the VM therefore does not establish successful dependency execution.

## Correction boundary

- Reject unresolved **emitted static imports/re-exports** in compiler admission,
  before a normal Studio session or successful Player content build is created.
  Do not instantiate guest module factories outside authoritative execution.
- Match the installed guest resolver: exact `@aigame/sdk`, otherwise relative
  paths over explicitly registered module sources, in exact/path.ts/path/index.ts
  order. No filesystem search, package manager, Node resolver, SDK fallback or
  private engine handle is introduced. Preserve UTF-8 length and path bounds.
- Erased type imports and unused imports must not acquire runtime dependencies.
  Locally declared functions named `require` must not be mistaken for generated
  CommonJS import operations. Dynamic expressions remain guarded by the actual
  guest resolver and failed-session behavior; this check must not claim to prove
  their success statically. Existing cycle handling remains unchanged.
- Emission/dependency metadata is immutable, bounded and charged to the compiler
  cache. Source/declaration/manifest changes must invalidate the relevant result.
  Admission is cold work; no parsing, scanning or I/O enters input or Tick paths.
- Report a structured error with importer source, requested specifier and stable
  code. Preserve the baseline raw report. Strengthen its check to assert the new
  earlier compiler rejection and ordinary-session rejection; separately retain
  the guest's lazy unavailable-import failure semantics through raw compiled input.

## Verification

Use declared relative modules (including parent traversal within the source root
and index.ts), SDK imports, import/re-export syntax and erased types as controls.
Reject absent/unregistered static targets and external packages. Check cache
reuse and changed module catalogs. Run the real compiler/session/build negative,
three-preset SDK gate and isolated closure verification, plus existing compiler
cache/type checks appropriate to the change.

The running N06 lifecycle capture must finish before changing its production
compiler inputs. Its original scope, failures and memory limits remain unchanged.
