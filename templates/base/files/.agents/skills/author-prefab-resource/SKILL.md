---
name: author-prefab-resource
description: Create or edit Prefabs and imported resources, including instances, dependencies, reimport, and provenance.
---

# Author Prefabs and resources

If a Studio completion Goal is active and its tools are available, read
`completion.run_current` before generation and after restart. Respect its waiting
reason, budget, and linked idempotent Job instead of submitting a replacement
request. Unrelated local or Codex Goals do not require this Studio tool.

Inspect the source object subtree before creating a Prefab. Instantiate through `prefab.instantiate` so the Scene records its source; use `prefab.apply` only when instance overrides should become reusable defaults and `prefab.revert` when the source should win.

`prefab.create` accepts a nonempty, unique selection of existing objects and
includes their descendants. Selecting both an ancestor and its child produces
one true root. External parents are detached; local Transform values and source
IDs remain unchanged. Instance placement under a different parent therefore
needs an explicit reviewed Transform edit. Prefab paths end in `.prefab.json`;
authoring and native preparation share hierarchy admission (closed parents,
exact roots, no cycles and bounded source). This does not imply nested Prefab
inheritance, automatic rewriting of arbitrary component strings, or live updates
of an entire instance tree.

Apply preserves source Component IDs; revert preserves matching instance IDs.
Revert also resets source-owned values, including Transform, so restore intended
placement in the same ChangeSet. Inspect the preview for stable IDs and collision
values before application. If legacy repeated Component types produce
`PREFAB_COMPONENT_IDENTITY_AMBIGUOUS`, pass `componentIds` mapping source Component
IDs to the intended existing instance Component IDs; never pair them by array
position or delete/recreate referenced components. Refresh other instances with
reviewed `prefab.revert` operations; source edits are not automatic live inheritance.

Distinguish authoring-time `prefab.instantiate` from runtime spawning. Inspect
the selected runtime manifest and installed SDK before choosing a gameplay API.
Legacy `spawnPrefab` shallow-merges each `componentOverrides` entry into the
source Component's data; nested values replace whole fields, not deep-merge.
Supply only differing fields and leave shared defaults in the Prefab.

Native runtime spawning uses `instantiatePrefab(prefabId, instanceId)` with an
explicit catalog in `game-project/4` (or a later implemented version supporting
that catalog). Register source paths in `prefabs`; the loader validates and
compiles the catalog once. The call returns source-to-instance object IDs and
queues the typed group until callback exit. It has no legacy overrides argument.
Authoring a Scene instance does not register a runtime catalog. Check the native
contract for supported object metadata and components; do not flatten a hierarchy
or discard disabled/hidden state merely to pass validation.

When the selected runtime implements `render:sprite2d` and `ui:image`,
`atlasRegion` is a comma-separated
`x,y,width,height` pixel rectangle in the source image, not normalized UVs.
An empty string uses the whole image. Sprite `size` sets its world footprint;
validate the actual frame and retain the Collider's independent gameplay size.

Inspect `resource.dependencies` before moving or replacing a resource. Preserve `assets/asset-manifest.json` identity, provenance, source hash, and generator metadata. Use `resource.reimport` after source bytes change. Generated candidates remain drafts until selected under the configured review policy, and provider credentials must stay in the Studio credential vault.

Use a ChangeSet for every project mutation and include affected Scene, Prefab, resource, and test files in the review.

Before generation, call `asset.provider_health` and `asset.estimate`. Request a
media capability (`image`, `soundEffect`, `music`, or `speechGeneration`)
without choosing a vendor unless the user
explicitly asks for an override; `.ai/tool-routing.json` owns the provider and
model choice. The `local-placeholder` provider is a deterministic test fixture,
not an AI model. Studio applies the human-configured `always`, `budget`, or
`auto` approval policy in its main-process broker. Never attempt to change that
policy from a project file or prompt. Keep candidates outside project authority,
support cancellation, and use `asset.recommend` with explicit evidence. Only a
human or configured review policy may select a candidate. Studio's candidate
review displays the exact `asset.generated.import` file scope; **确认导入**
selects and applies that validated ChangeSet with one confirmation. Do not ask
for a second approval of unchanged, already confirmed import scope. Changed
candidate bytes, project baseline or scope require a fresh review; unrelated
Scene/Prefab edits retain normal ChangeSet approval. Agents may register and
recommend candidates, but cannot call the native human confirmation action.
Other writes remain subject to existing task authorization and effective tool
approval policy. Never place a
credential value in project files, ChangeSets, logs, replays, builds, or Git;
Studio supplies only an encrypted OS reference to the broker.

When a trusted Codex media tool produces the bytes instead of `asset.generate`,
place the output in the project-controlled `.aigame/local/asset-candidates`
area and call `asset.register_tool_output` with the real Provider/model labels,
prompt, output hash, stable Tool Call ID, and idempotency key. Registration only
adds the candidate to Studio review; it must never claim provider authorization,
select the result, or mutate project authority.
