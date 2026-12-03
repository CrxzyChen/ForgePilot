# Scene assembly, lifecycle and pause

Read the installed SDK and runtime manifest first. These contracts are explicit;
do not upgrade a project or infer support from this document alone.

- `native-game-flow/1`: one declared gameplay System owns typed progress. Define
  defaults and `carry_on_restart` per field. Use `requestGameFlow` with the
  declared catalog Scene ID and `continue`, `restart` or `new_game`; Application
  installs the compiler's complete replacement candidate. Do not copy World or
  VM state into editor/module globals. Save/load remains the selected mailbox
  contract, and failed candidates must preserve the active scene/state.
- `native-object-behavior/2`: declare bounded object bindings, each with a System
  and its writable state Component. Use `defineBehavior` and the callback's
  instance context; initialize/enable/disable/restore/parent/destroy are owned by
  Runtime and World facts. Destruction receives retired authority; it cannot
  mutate the destroyed object. Behavior/1 remains a separate supported contract.
- `native-game-pause/1`: enumerate every System and scalar action as control or
  gameplay, plus routed events. One control System owns pause; it may write only
  separate UI/schema components. Behaviors and progress owners use gameplay.
  Control/UI continues while gameplay time stops. Debug pause and OS suspension
  are separate. Held gameplay input needs neutral release before a fresh press.
  Regions/network/advanced animation combinations still reject when unsupported.

Author Scene objects and Prefabs through semantic transactions. To build another
independent runtime Scene from saved source, explicitly use `scene.duplicate`
with `runtime: {version: 'native-scene-source/1', sceneId, manifest}`. Choose a
new ID and unused JSON path under `scripts/`; the operation copies one uniquely
associated runtime manifest and updates `scripts/scenes.json` atomically. It
preserves object/Component identities and permissions; it does not guess access
for new objects or automatically register runtime Prefabs. Plain duplication
still copies only the Scene. Preview/approval, source guards and undo remain
required for AI-originated changes. File creation is not runtime validation:
compile and run the authored combination through ordinary Player/Studio.
