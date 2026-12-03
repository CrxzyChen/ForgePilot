# AI Game Project format — 1.0.0

An AI Game Project is a portable directory shared by Studio, Codex, Engine MCP,
the script host, tests, and the standalone builder. Files in the directory are
the authority; Studio layout and caches are not gameplay state.

## Required shape

```text
my-game/
├─ project.aigame.json
├─ AGENTS.md
├─ .codex/config.toml
├─ .agents/skills/*/SKILL.md
├─ .ai/{providers,tool-routing,budgets,permissions}.json
├─ capabilities/components.json
├─ scenes/*.game.json
├─ prefabs/*.prefab.json
├─ scripts/
│  ├─ game-sdk.d.ts
│  ├─ native-runtime.json (native SDK v2) or runtime.json (legacy SDK v1)
│  ├─ behaviors/*.ts
│  └─ systems/*.ts
├─ assets/asset-manifest.json
├─ input/actions.json
├─ settings/project.json
├─ tests/*.test.json
├─ replays/*.replay.json
└─ build/windows.{development,release}.json
```

`.aigame/`, `out/`, generated bundles, recovery locks, credentials, and window
layout are local or derived data and are ignored by source control.

## Manifest

`project.aigame.json` records stable project identity, engine/project format
versions, startup Scene, exact template lineage, build targets, capabilities,
and source paths. Serialized paths are project-relative and use `/`.

```json
{
  "schemaVersion": "1.0.0",
  "id": "local:my-game",
  "name": "My Game",
  "engine": {
    "version": "0.2.0-alpha.1",
    "projectFormat": "1.0.0"
  },
  "entry": { "scene": "scenes/main.game.json" },
  "templates": [
    { "id": "core:base", "version": "1.0.0" },
    { "id": "core:2d", "version": "1.0.0" },
    { "id": "core:empty", "version": "2.0.0-alpha.1" },
    { "id": "core:windows", "version": "1.0.0" }
  ],
  "targets": ["windows-x86_64"],
  "defaultTarget": "windows-x86_64",
  "capabilities": ["2d", "ai-changesets", "deterministic-replay"]
}
```

Empty is the neutral mixed base. New Empty 2D, Empty 3D and mixed Empty projects
use the native runtime by default, with `native-project/3`, `/7` and `/8`
respectively. They compose the shared `core:native-sdk-v2` template plus their
`core:native-2d`, `core:native-3d` or `core:native-mixed` dimensional layer.
Omitting the preset selects native mixed Empty. These are not game genres.
Mixed objects share hierarchy but use independent dimensional transforms and
cameras; supported 2D presentation overlays 3D. See the
[mixed project contract](testing/ROUND-10-NATIVE-MIXED-PROJECT.md) for verified scope.
An explicit `runtimeSdk: legacy-v1` creation request preserves the legacy
dimensional templates. Opening an existing project does not migrate its SDK.

## Scene 2.0

Each Scene declares `schemaVersion`, stable `id`, display `name`, `space`, and
an ordered `objects` array. An object has stable ID, name, parent ID, sibling
order, authoring visibility/lock, and Component instances. Components have
stable instance ID, registered type, enabled state, and schema-validated data.

The production core knows generic Scene/Object/Component semantics only.
Project domain types such as `pong:velocity`, `collect:pickup`, or `tank:health`
are declared in `capabilities/components.json` and remain project-owned.

## Script runtime

The selected SDK determines the versioned runtime manifest. Native projects use
`scripts/native-runtime.json`: source modules, ordered systems, writable component
keys, object namespaces, seed, semantic inputs and selected builtin components.
Optional physics, resources and persistence require their installed contracts;
the default 3D template does not imply complete native support for every editor
component. Native lineage remains authoritative if its manifest is missing:
startup reports an error rather than falling back to legacy execution.

Legacy projects use `scripts/runtime.json`. It declares modules,
Systems, typed Commands and Events, deterministic phase order, resource
budgets, and hot-reload policy. Objects attach a behavior with `core:script`
and a project-relative `data.path`.

TypeScript source is compiled for the sandboxed host during run/test/build.
`scripts/game-sdk.d.ts` is generated editor support; it does not grant APIs
beyond the versioned host contract.

## Native navigation source

Native `/7` and mixed `/8` projects with selected 3D scene physics may select
`navigation: {"version":"native-scene-navigation/1","source":"navigation/main.json"}`
in `scripts/native-runtime.json`. The portable project-relative JSON file follows
`schemas/native-navigation-source.schema.json`: indexed geometry, generation
configuration and stable agent/body bindings are authoritative; cooked meshes
are derived. Agents require unique centered non-sensor kinematic capsules that
fit the generation radius and height. The file participates in project identity
and definition-cache invalidation. Installed `navigate`, `cancelNavigation` and
`readNavigation` operate on semantic agent IDs. Optional `obstacle_writers` lists
existing system IDs authorized to call `updateNavigationObstacles`; omission
grants no writes. `readNavigationMesh` returns the committed bounded catalog.
Obstacle edits affect navigation, not physical collider creation; complete
physical disk saves remain unsupported. See
[ordinary-project evidence](testing/ROUND-10-NAVIGATION-PROJECT.md) for tested scope.

## Native animation clocks

Native `/5` through `/8` projects may select
`animation: {"version":"native-scene-animation/1","source":"animations/clocks.json"}`.
The source follows `schemas/native-animation-clock-source.schema.json` and binds
semantic instances to scene `animation:clock` components. The compiler installs
the engine clock schema; projects cannot override it. Source changes invalidate
the compiled revision. Scoped `readAnimation`/`controlAnimation` support playback,
pause, resume, seek and speed with explicit bound-component write permission.
This selection controls clocks. Native `/7` and `/8` projects can also select
`animation: {"version":"native-scene-animation/2","source":"animations/clocks.json","skins":"animations/skins.json"}`.
The skins document is `native-animation-skins/1` with bindings containing
`object`, `component`, `instance`, `sourcePath`, `sourceHash`, and `skinId`.
The compiler admits immutable skin bindings and projects committed clocks into
Studio/Player animation bindings. Same-instance material parts share a clock;
unchanged playback advances using snapshot Tick. Dynamic skin lifecycle and
advanced animation/event delivery are not established by this path. See
[clock scope](testing/ROUND-10-ANIMATION-PROJECT.md) and
[projection evidence and remaining limits](testing/ROUND-10-NATIVE-ANIMATION-PROJECTION.md).

## AI operating files

`.ai/tool-routing.json` follows
`schemas/asset-tool-routing.schema.json`. It maps a stable media capability to
a provider, opaque named-credential reference, and model ID; Agent tools
normally send only the capability and generation brief. The credential's
secret and provider-specific connection fields, plus the user's generation
approval mode, are global Studio state and never belong in this file.
The canonical capability names are `image`, `video`, `music`,
`speechRecognition`, and `speechGeneration`; `audio` is retained as a legacy
read alias for `speechGeneration`.

- `AGENTS.md` defines project rules, quality gates, and authority boundaries.
- `.agents/skills/` teaches discoverable authoring, testing, release, repair,
  and dimension-specific workflows.
- `.codex/config.toml` enables the project Engine MCP launcher without embedding
  a machine-specific absolute path in authored content.
- `.ai/*.json` stores provider aliases, routing, budgets, and permissions.
  Secret values never belong in the project; only secure credential references
  may appear.

## Writes, ChangeSets, and recovery

Human UI actions call typed semantic commands. Codex proposes the same commands
through Engine MCP. Writes validate stable IDs, schemas, references, and path
containment before atomic replacement. AI mutations are durable ChangeSets:
preview, approve, apply, test, audit, and exact rollback are separate states.

Studio-local workspace state lives in `.aigame/local/workspace.json`. It may
restore open tabs, docks, and selection, but cannot override project files.

Studio undo history lives in `.aigame/local/workspace-history.json`. Studio
reads existing 1.0.0 histories. Once that file reaches 1 MiB, the next history
write converts it to a 2.0.0 header. The header records the cursor and the
length and SHA-256 of the committed prefix of a JSONL file in the adjacent
`workspace-history-payloads/` directory. Back up and restore the header and
payload directory together while the project is closed. A Studio build that
reads only 1.0.0 histories can overwrite the 2.0.0 header on its next edit.
Keep a pre-conversion backup when downgrading Studio.

## Project Doctor and compatibility

Project Doctor checks the manifest, startup Scene, Scene 2.0 structure, stable
IDs, scripts/runtime, project Skills, Engine MCP handshake, build files, path
safety, provider references, writable local state, and interrupted transaction
recovery. Opening a newer unsupported project never silently downgrades it.

Round 03 projects use project format `1.0.0`, Scene/runtime
`2.0.0-alpha.1`, and engine `0.2.0-alpha.1`. The older root Game IR format is
historical and lives under `examples/tank-legacy-regression/`; migration is an
explicit project conversion, not a production fallback.

## Build authority

Environment presets use `environment-preset/1`. A selected library release is
copied into `assets/library/<slot>/environment.environment.json` and recorded in
`assets/library-lock.json` (`shared-asset-lock/2`). Connecting a library does not
import its contents or apply scene changes. Applying a preset is a reviewed
project transaction that copies adjusted parameters into existing scene light
components; library upgrades and rollbacks do not overwrite those scene values.
Ordinary runtime packages consume compiled components and need neither the
library nor the preset JSON. See
[C08](development/contracts/C08-ENVIRONMENT-PRESETS.md) for version admission,
ownership, failure boundaries, and evidence.

Development packages may contain diagnostic metadata. Release packages contain
only the generic player, compiled project package, transitive runtime assets,
manifest, license/provenance, and hashes. Release excludes Studio, Codex,
Node.js, Rust, TypeScript source/maps, tests, replays, cache, audit data, and
credentials.
