# ADR 0025: AI-native model documents as game-project resources

Status: accepted product boundary; implementation contract for Round 06.
Date: 2026-09-06. Scope follows the owner's explicit confirmation of a separate model editor within Studio, usable by Copilot, producing resources for the same game workflow.

## Decision

Studio owns a model document mode, not a separate modeling application or an embedded external DCC UI.
A file-native Model Recipe is authoritative for authored geometry. Generated meshes, previews, runtime/GPU handles and editor state are disposable. Game IR remains authoritative for gameplay and scene instances.

The model document can be opened independently of a scene. Its output is a resource, not a scene entity. Scenes and Prefabs reference stable resource IDs; components and scripts attach behavior separately. Rebuilding a model must not replace gameplay entity IDs or erase behavior.

## Shared command boundary

Human tools and MCP share registry commands, source-hash preconditions, structured diagnostics, preview, configured authorization, atomic ChangeSet application, audit and rollback. UI drag previews are ephemeral; the committed edit is one transaction. AI must not mutate renderer memory or address array indexes as authoring identities.

Parameters and operations are declarative and bounded. Library/version choices are private adapters, selected by P35 conformance evidence. No arbitrary eval, network access or project-external filesystem access is implied by a modeling request. Existing approval configuration is respected without bypassing validation or audit.

## Source / artifact / instance

The source has versioned model/part/material IDs, units, coordinate convention and a bounded parameter dependency graph. Semantic references such as part:roof survive dimension changes; deleting referenced parts produces an explicit diagnostic.

An artifact is bound to sourceHash, generatorVersion, adapter tuple and contentHash. Publishing the artifact, manifest and resource dependencies is transactional. A failed build preserves the last valid artifact but marks it stale; stale output cannot silently satisfy a release gate.

Shared asset edits show all affected references. A private variation creates a distinct resource ID with explicit provenance. Manual colliders, script bindings and Prefab overrides are preserved; collider regeneration is a separate command.

Imported meshes retain imported provenance; an importer never pretends to reconstruct a parametric source from arbitrary mesh bytes. R6 must import declared static subsets of external GLB/glTF 2.0 and OBJ/MTL, including UVs and base-color textures, and export the declared GLB subset. FBX and .blend adapters are deferred. See [the import contract](../rounds/ROUND-06-MODEL-IMPORT.md); round-trip tests from our own exporter alone are insufficient.

Imported source authority is the project-owned original/dependency snapshot plus a versioned import descriptor, stable part/material mapping and editable override layer. Normalized meshes are derived. Reimport must reconcile identity, preserve unambiguous overrides and gameplay bindings, and reject ambiguous mappings instead of silently retargeting them. No source-directory dependency may survive into a portable game package.

Import inspection, proposal, apply, editing and reimport use the same human/MCP command boundary and configured authorization. Unknown required extensions, unsupported deformation, dependency escapes and resource-budget violations are structured errors. Any allowed material simplification must be explicit and appear in the compatibility report, never as a claim of lossless import. Imported metadata grants no script execution or network authority.

## Coordinates and determinism

An explicit unresolved mesh or object texture reference must not be represented as a successful primitive fallback. The derived render drawable carries optional `resourceIssue` with `code`, authoring `componentId`, `field`, `reference`, and `reason` (missing, invalid, unavailable, ambiguous, or kind-mismatch). Studio shows the issue and clears stale content; the native Player rejects it during package verification and live steps. Empty mesh references retain the existing primitive behavior. This optional addition is part of the unreleased `3.0.0-preview.1` projection schema; older snapshots remain readable, but old strict consumers cannot be assumed to accept the new field. It does not mutate Game IR or replace file/hash validation at resource loading boundaries.

R6 recipes use meters, right-handed Y-up and normalized quaternion rotations. UI angles are converted explicitly. Existing 3D authoring/runtime transform differences need versioned compatibility checks; 2D degree semantics are unchanged.

Headless modeling and validation do not depend on a window, GPU, wall clock or unseeded randomness. Mesh hashes are reproducible for a recorded compatibility tuple; GPU screenshots use documented tolerances, not a universal bitwise promise.

## Product and legal boundary

This extends the historical MVP non-goal concerning 3D only to bounded static-model authoring and its runtime/resource integration. It does not add sculpting, skeletons, CAD certification or a second application.

The root Apache-2.0 license does not relicense dependencies, copied upstream code or imported media. Optional Blender or cloud providers require their own adapter/license/provenance review and must not become hidden installation or credential requirements.

## Evidence

A phase is complete only with the Round 06 checklist evidence. A model shown in an editor is insufficient: resources must appear correctly in the running game and exported Player. The independent Copilot run and human observations are separate from developer-assisted fixtures.
