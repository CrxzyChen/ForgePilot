---
name: author-scene
description: Create or restructure Scenes, object hierarchies, and Components in an AI Game Studio project.
---

# Author a Scene

Inspect `scene.list`, the target Scene, and `component.types` before editing. Choose Component types only from capabilities enabled in `project.aigame.json`.

Read `runtimeSupport` from `component.types` when provided: match its backend
and manifest, then check state, scope and limitations. `available` does not certify
performance; absent or `unverified` metadata requires checking the installed
runtime contract. `unsupported`, `not-selected` and `invalid-configuration` do
not establish executable support; resolve the reported cause before relying on it.
Editor registration does not establish runtime support.
For Game SDK calls, consult `runtime.sdk.describe` when the installed tools
provide it (also exposed as `runtimeSdk` in `capabilities.list`). Check operation
cost, visibility, limits and minimum manifest version; metadata alone does not
prove execution, installed evidence binding or performance qualification.
When discovery reports `requires-capability-selection`, follow the installed
manifest contract for `requiredCapability`; this state alone does not require a
version upgrade. `requires-manifest-upgrade` needs a deliberate version migration.
Make either change only within the authorized task and re-check availability.
For native scene hierarchy, rendering or resource compatibility, consult
[native scene contracts](references/native-scene-contracts.md) for the applicable
manifest examples, then verify the installed contract. Legacy scene work does
not require these native notes.

For selected native physics, character movement or navigation, read
[native motion contracts](references/native-motion-contracts.md). It explains
explicit content selection, deferred intent visibility, stable IDs,
physical/navigation obstacle distinction, bounded failure and the complete-save
boundary. Check the project's installed backend before using these notes.

For controller state, render policy and semantic socket followers, consult
[render and animation](../author-gameplay-feature/references/render-animation.md)
after checking the installed Game SDK backend and selected manifest.

Use stable object and Component IDs; use semantic `scene.*`, `scene.object.*`, and `scene.component.*` tools instead of editing array positions. Preserve parent relationships and reject hierarchy cycles. Scene creation, startup selection, visibility, locking, reparenting, duplication, and Component fields must remain reproducible in the authoritative files.

Submit all mutations as one coherent ChangeSet when they implement one intent. Explain the resulting hierarchy and expected diagnostics, then inspect the complete proposal and apply when existing task authorization and the effective tool approval policy permit it; stop only for an actual permission gate or missing authorization. Validate the changed Scene and check the affected behavior using the selected backend. Reuse relevant tests; add a deterministic regression assertion when it protects meaningful runtime behavior. Appearance-only changes need an appropriate visual check, not new test infrastructure.
