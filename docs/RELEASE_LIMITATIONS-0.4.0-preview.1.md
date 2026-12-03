# ForgePilot Studio 0.4.0 Preview 1 — delivery limitations

## Current candidate: Round 07 toolchain

Windows x64, unsigned portable ZIP. This is a local development candidate, not
an external release or independent user acceptance. STUDIO-BUILD-MANIFEST.json
binds source content hash, commit, dirty state, binary hashes and clean-path gate.
A dirty source snapshot is not an eligible clean release candidate.

R7 character modeling acceptance was cancelled, not passed. R6 was owner-accepted
and closed with its historical 30/40 engineering record; this candidate does not
reopen R6 or convert unexecuted independent checks to passes.

R7 adds editable continuous control meshes, symmetry/subdivision, sweep/loft and
thickness, face-corner UVs, UV editing/checker observations, shared material sources,
five texture channels, supported PBR/Toon/outline controls, light/shadow settings,
and structured model/resource observation and export reports. Source remains
authoritative; GLB, render geometry, previews and caches are derived.

The real Studio Copilot signal-lantern workflow demonstrates original non-character
model/UV revisions, generated texture binding, scene setup, deterministic tests and
a verified native game ZIP. Initial host application, paid-job execution and
delegated media review/import were supervised and recorded; it is not entirely
unattended. A static prop demo is not a complete gameplay loop. The test asset is
separate from Studio; unspecified model license and provider-output image
provenance do not grant public redistribution.

## Modeling, import and rendering boundaries

- Static authoring only: no sculpting, skeleton/skin/animation authoring, FBX or
  .blend editing. GLB/glTF/OBJ imports retain supported subsets and editable
  overlays, not reconstructed original parametric history.
- PBR is bounded metallic/roughness direct lighting, not full environment reflection
  or IBL. Display output is fixed SDR/sRGB, not HDR or a color-management suite.
- Emission does not imply bloom or illuminating nearby surfaces. Shadows support
  bounded single-directional-light mapping, not dynamic global illumination.
- Transparent-object sorting is not universally correct for intersecting or
  self-overlapping transparent surfaces.
- Toon and outline use ForgePilot extras. Standard external glTF viewers can lose
  these features. Read exportCompatibility and MODEL-EXPORT-COMPATIBILITY.json;
  parsing a GLB does not guarantee identical appearance. Model export excludes
  scene lights/cameras, preview settings and editable control cages.
- UV projection/packing does not automatically fix internal folds or hidden cap
  overlaps. Large thickness can self-intersect. Geometry checks do not certify
  art quality, universal watertightness or reference likeness.
- The signal lantern retains curved-rim UV skew, buried sweep-cap overlap, a dark
  handle and visible golden shell grain. These are not silently marked fixed.
- Runtime/version changes can mark generated resources stale; rebuild through the
  resource workflow. Do not bypass version/hash guards to reuse stale metadata.

## Distribution and runtime

Studio includes Electron, Player, script host, Engine MCP, templates and official
Codex 0.153.4. No global Node.js, Rust or Codex is needed to run the portable app;
source builds still require the development toolchain. There is no installer,
signing, automatic updater or Store release. Removing the app does not remove
projects or OS-user data. Windows x64 is the delivered target; mobile, browser and
mini-program export are not delivered.

The 2D/3D simulation uses the declared deterministic script/physics subset.
Complex physics constraints, networking and a complete animation suite are not
delivered. The script host is not a hostile-project security boundary.

When old game output cannot be cleaned, a build can use a new build-XXXXXX folder.
Use the report's exact outputDirectory/zipPath; old output may be incomplete.
Retained generations consume disk space and are not automatically reclaimed.
Game ZIPs exclude editable source, Studio, Codex, instructions, tests and private
caches; retain the separate editable project.

## AI, generation and credentials

Copilot requires supported sign-in and network access. Model catalog visibility
does not guarantee account access. Supported reasoning settings follow the live
catalog. Stop an active Goal and await turn completion before switching its model;
seamless active-Goal model switching is not delivered.

Credentials stay in the OS-user store, not the editable delivery archive.
Provider/model routing and entitlement determine available generation. Scoped
OpenAI/Bailian image, supported Bailian speech and ElevenLabs sound/music adapters
are not universal compatibility. Video is not claimed as delivered. Prices and
availability are external; unknown cost is not free. Cancellation or timeout
requires reconciliation before retrying potentially billed work.

Configured policy, validation, preview, audit and rollback remain in force.
Owner delegation does not let an agent grant itself authority or expose secrets.
AI-delegated review is not manual-human review. Machine checks and provenance
metadata do not establish perceptual quality or legal rights.

## Acceptance status

R7 P42–P45 have engineering evidence. Editable relocation/rebuild is same-machine
evidence; desktop handoff, independent environment, final delivery evidence and
explicit user confirmation remain separate requirements. Clean PATH/user-data
tests do not prove a separate machine or network isolation. The required full
check has a recorded sandbox P15 GPU startup failure; separate native checks do
not make that full command pass. This candidate is not production-ready or
independently accepted.
