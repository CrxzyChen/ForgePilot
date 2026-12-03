# N07-01 SDK and content admission

Identity: `engine-sdk-content-admission/1`, frozen 2026-10-17 before new N07 checks.

## Scope

Use the sole installed `game-sdk/2` declaration and `@aigame/sdk`, current
`game-project/N` content selections and actual compiler/runtime contracts.
Explicit supported content versions are not historical SDK fallback. Old SDK
selectors, old `native-project/N` labels and unsupported manifests remain rejected.
ADR 0028 defines ownership; actual source paths and dependencies follow ADR 0029.

Reuse the existing three-preset SDK gate and installed contract/type checks.
Exercise public compilation, real guest execution, ordinary Studio registry
commands, and standalone Player admission. Attribute each observation to its
actual layer; an editor registration or type declaration proves no runtime output.
The detailed rendering/audio/UI/physics/navigation/animation claims remain bounded
by their existing vertical-slice evidence and installed content version.

## Required evidence

- Fresh 2D, 3D and mixed template projects install the same SDK and all referenced
  shared-skill resources. Actual scripts advance and reopen deterministically;
  Studio and Player consume the compiled program without an alternate SDK.
- Old SDK/version selectors, unknown capability selections, missing resources and
  missing script dependencies fail before creating a continuing live session or
  successful build. Preserve concrete codes and failed output rather than counting
  a generic exception as every negative case.
- A temporary isolated content build is produced through the actual compiler/build
  path, with its selected resource closure and checksums. Relocate the result and
  make the test source project unavailable. The copied Player must validate/run the
  result with a system-only PATH, without reading the original project directory.
  Missing/corrupt copied resources must be rejected; restoring them restores the
  same package behavior. Target-scene resources must be included, not only entry
  resources. No installation or publication is authorized by these checks.
- Bind source, exact executables, installed declaration, fixture, compiler output,
  commands and raw reports. Preserve original test identities, failures and skips.
  New failures freeze their source inputs before fixes; do not weaken existing gates.

## Boundaries

This establishes content admission and isolated build correctness. Actual window
input/audio/UI/save integration is N07-03; complete five-layer capability reporting
is N09-01. Headless verification alone does not establish visible output, physical
devices, performance, continuous memory qualification or release readiness.
Pending N06 listening and physical-device deferrals remain explicit and cannot be
converted into PASS by this task.
