# N08 Studio renderer nursery capacity

Frozen before implementation, 2026-10-17. Active plan `engine-product-development/1`,
N08-01 only. This is not resumption or completion of a historical task.

## Evidence and change

Current failed 39-cycle boundary evidence is
`artifacts/engine-product/N08/boundary-drift-__3ovmos/result.json`.
Current diagnostic `artifacts/engine-functional/N08/studio-allocation-attribution-1/run-QsOFoD/result.json`
preserves all 39 UI200/audio32 lifetimes and 120 changing composed captures per
lifetime. At equal-DPI cycles 8 and 38, native memory-infra attributes about
18 MiB more renderer young-space reservation and about 26 MiB more Browser
utility V8 young-space reservation. Occupied JS heap oscillates under natural GC;
DOM node count is stable. This does not prove absence of leaks. Blink committed
capacity and GPU allocations are separate owners and remain measured.

The earlier isolated renderer `--max-semi-space-size=4` experiment preserved
six static pixel comparisons and the 30-cycle functional workload; its original
first-warm RSS failure remains. The later adopted 9-warm/30-measured policy is
not retroactively applied to that shorter run. Historical mechanism evidence
does not qualify this candidate. Relevant tool: `check-r16-long-nursery-evidence.py`;
raw run: `artifacts/engine-functional/r16-long-nursery-policy/run-cfJ9WS`.

Apply a fixed 4 MiB V8 semi-space startup setting through Electron's `js-flags`
switch before renderer initialization, in the ordinary Studio main entry. Do
not change Node startup flags or any runtime/compute/MCP Worker resource limits.
Preserve other existing JS flags, append the selected capacity last, and verify
the actual installed runtime's behavior. No environment-specific benchmark
path, forced collection, cache purge, reduced content, extra warmup or restarted
user client. This bounds one VM allocation policy, not renderer RSS, Blink,
native, GPU or whole Studio memory.

## Required verification

- Installed Electron mechanism check: renderer actual V8 new-space capacity
  after bounded allocation work; existing 8 MiB request/native Worker limits
  and observed young-space behavior; cold startup and clean shutdown. This is
  mechanism verification, not a synthetic performance qualification.
- Current complete Workbench ordinary open/pause/stop/reopen, UI200/audio32,
  DPI 1/1.5/2 rotation and in-session transitions; exact composed static pixels
  and all 120 changing composed captures per lifetime. Retain original resource,
  input and retirement assertions. Preserve shell layout and styles.
- No claimed memory qualification from diagnostics or post-close endpoints:
  fixed 9 warm plus 30 measured cycles, three independent parents, continuous
  100 ms whole-owner-tree sampling, unchanged v3 peak reserve/drift guards.
  Keep failed peaks, sampling gaps and every attempted run.
- Keep CPU/allocation/GC tradeoffs explicit. Current larger editor/capacity and
  ordinary input/complete-frame performance must be verified before final
  adoption/qualification. Studio capacity failure remains if another owner
  still exceeds budget; renderer configuration alone cannot complete N08-01.

No installation, publication or active-client replacement is authorized.

## Installed-runtime measurement correction

The first completed mechanism run (`N08/studio-renderer-capacity/run-krLOxa`)
failed the probe's assumed `new_space.space_size <= 8 MiB` assertion in both
arms. Keep that gate, raw traces and `renderer-capacity-pSm708/check-before.mjs`.
Electron 44.1.1/Node 24.19.0 reports 8,912,896 bytes in both selected 8 MiB
Workers, with identical 549,453,824-byte VM heap limits; main-thread capacity
and heap limits also match between arms. These API quantities are not
interchangeable. No cause for the 512 KiB difference is inferred.

The corrected mechanism check retains the actual resourceLimits value of 8,
reports the nominal-vs-observed comparison without calling it an RSS budget,
and requires the Worker and main observations to be unchanged between arms.
It preserves the renderer native reservation check and all allocated work.
This corrects a probe assumption; no adopted v3 memory limit is changed.
