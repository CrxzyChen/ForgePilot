# N08 ordinary Studio startup capacity

Frozen before implementation, 2026-10-18. The current matrix
`studio-memory-matrix-uotusuf3` finishes 39 lifetimes / 4680 changing frames and
6097 complete native samples. Its complete DPI 1.5 private tree slope is
33.9453125 MiB against 30.72 MiB; helper lifecycle evidence is also incomplete.
The byte-syntax optimization remains useful but does not resolve this failure.
Observed main heap capacity still expands to approximately 74 MiB. Existing
renderer-only policy does not constrain the already-created main isolate.

Electron requires main-process V8 switches on process startup:
https://www.electronjs.org/docs/latest/api/command-line-switches#--js-flagsflags
Use the installed runtime to verify effects, including Workers; do not infer
main-only distribution or a total memory cap from flags or resourceLimits.

Add a minimal std-only native bootstrap in `studio/electron/native-launcher`,
owned by the Studio shell, with no engine-domain dependencies. Both the ordinary
development command and Windows desktop executable must use it. Windows layout
keeps resources/app and DLL locations unchanged: the bootstrap is
`AI Game Studio.exe`, and Electron is its sibling `AI Game Studio Runtime.exe`.
Packaging source is updated, but no package, installation or publication runs
are authorized by this work. Tests may create isolated startup fixtures.

The bootstrap supplies `--max-semi-space-size=4` before Electron initializes.
Merge user js-flags into one argument, preserving other flags and app arguments,
with the framework nursery setting last. Preserve Unicode/spaces without shell
interpolation. Development explicitly supplies absolute runtime and entry paths;
installed startup discovers only its fixed sibling runtime. No fallback runtime,
automatic restart, forced GC, idle trim, reduced workload, old-space reduction
or performance qualification from a pure command-line test. Clear inherited
ELECTRON_RUN_AS_NODE for GUI startup; native MCP continues to use the actual
Electron process.execPath and its existing explicit Node-mode launcher.

Wait for the actual runtime, preserve nonzero exit status (bounded to the existing
portable ExitCode representation), report structured startup errors, and never
terminate or replace an existing user client. Test missing paths, argument
roundtrip, flag collisions, actual successful and failed child exits. The native
bootstrap is not a simulation host and adds no world or protocol handles.

Verify actual main, renderer and representative Worker nursery behavior using
the installed Electron; preserve their original allocation work and heap-limit
observations. Then run the ordinary Studio three UI200/audio32 lifetimes with
360 changing captures, six static pixel pairs, and native resource retirement,
plus the original complete editor/review/apply/inverse capacity scenarios.
These are mechanism/functional evidence, not memory acceptance.

Before later numeric qualification, adapt collection to include the bootstrap
and its actual Electron child in the owned tree from suspended start, with
PID/birth/image identity, unchanged 100 ms cadence and original work. Preserve
all peaks and final-DPI cohorts. Existing direct-Electron receipts cannot prove
the new startup route. Helper ancestry must explicitly bind the Electron child
under the bootstrap; never broadly accept arbitrary intermediates or zero-fill
missing helpers. Collector/admission integration remains NOT_IMPLEMENTED until
its actual behavior is verified. All earlier failures and budgets remain valid.
