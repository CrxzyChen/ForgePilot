# P37 external import fixtures

These are test inputs, not bundled product assets. The importer must not generate
its own positive fixtures. `scripts/fixtures/p37-external-lantern.ts` pins the
complex fixture files by SHA-256; missing files or different bytes fail the gate.

## Provenance and reproduction

- Upstream: Khronos glTF-Sample-Assets, Lantern, CC0-1.0, revision
  `9429648735279342b4c32b8745f7904196607379`.
- Cache: `artifacts/r6-external-models/<revision>/Models/Lantern/glTF-Binary/Lantern.glb`.
- Input SHA-256: `a79458c4b02d695187a952f23a63b8bf278e7bc3d316a3c2a314f2d6974181f1`.
- Derived producer: Python 3.12.3, Trimesh 5.1.0, NumPy 2.5.3, Pillow 12.3.0,
  without SciPy. The original upstream exporter's version is unknown; this is
  explicitly a versioned third-party re-export, not an original versioned export.
- Run `scripts/generate-p37-external-obj.py` and
  `scripts/generate-p37-external-gltf.py` using that Python environment. Each
  exports twice and checks identical bytes; existing different fixture bytes are
  rejected, not overwritten. Generated provenance includes the script hash.
- Minimal independent primitive fixtures use
  `scripts/generate-p37-external-minimal.py` and their own pinned gate.

The fixture cache is prepared separately; the gate never silently downloads or
substitutes assets. Preserve the upstream license with any redistributed fixtures.

For a clean checkout with an existing independently generated cache, run
`node scripts/prepare-p37-fixtures.ts <cache-workspace> <clean-checkout>` explicitly
from the tooling workspace. This offline step copies only 28 pinned input/license
files after checking every SHA-256. It rejects conflicting destination bytes,
does not overwrite them, and never copies builds or prior test reports. The
source producer and reproduction requirements above still apply; copying is not
a new third-party export. Run `node scripts/check-p37-fixture-preparation.ts` to
verify repeat preparation and rejection of a corrupted existing fixture.

## Maintained gates

`npm run check:p37:external-complex` runs OBJ, GLB and glTF serially through one
shared runner. Each verifies 3 meshes / 5,394 triangles, selected texture bytes,
offline owned snapshots, unchanged-source reopen, deterministic GLB publication,
dependency guards, scene binding, both Development and Release packages, extracted
native verification, stale-build rejection, and exact undo. The OBJ legacy entry
`node scripts/check-p37-external-obj.ts` remains available.

`node scripts/check-p37-external-complex.ts --format=glb --gpu` additionally captures
both extracted packages and asserts non-flat frames. Run GPU gates serially.
Pixel assertions do not substitute for independent visual acceptance.

`npm run check:p37:external-minimal` covers the simpler independent fixtures.
`npm run check:p37:import-structure` adds structural editing and reimport cases.
These developer gates do not establish the complete human/Copilot import journey,
all remaining editing capabilities, or Round 06 delivery.

On this workstation, route process-local `TEMP` and `TMP` to
`D:\ForgePilot-Test-Temp-20260907` before test execution. Do not alter global
environment settings or delete unrelated temporary evidence.
