# R7 white-dress authoring — started, not visually accepted

## Hair first pass applied; visual revision required

Proposal `changeset:97202444-a1cc-4c2b-84e6-6be7ba36a55b` was checked and
applied by `scripts/review-r7-white-dress-hair.ts --apply`. It adds 20 editable
loft hair parts and two provisional brown materials, and changes 45 local nose/
philtrum/bridge support positions. Original cage topology, hands, eye parts and
original materials remain unchanged. Source hash:
`b84413dda426d1dd0c03a48db2f98354d4be42c7fafb2ce19120bc1046d9fe50`.
Local `stage-b-hair1/` records bound body and face observations. Front/profile
closeups and full-body back view were inspected: nose underside dark patch is
reduced; hair remains coarse, with thick block-like bangs, exposed side scalp
and separated straight back strips. Root continuity, thickness, taper and
layered curves need revision. Loft already uses smooth normals and sampled
profiles: do not misdiagnose all visible shape facets as the old sphere issue.
This is neither accepted hairstyle nor completed character. Review-script lint
passes. The originating authoring turn was still awaiting its terminal event
when the submitted proposal was applied; do not start a duplicate turn.

## Revision 6 applied: actual character exceeds old source limit

Studio Copilot proposal `changeset:1f435cf7-7737-430e-bbdd-a3c7a0a090aa`
was independently reviewed and applied. The source is now 3,266,142 bytes,
2,363 cage vertices / 2,438 faces. Fixed proposal/source hashes and the exact
shared-reducer result were checked; only the continuous cage geometry changed,
eye parts/materials remain identical. Removed vertices are confined to the old
98 hand placeholders; 16 retained ear positions moved. Source hash:
`c42653a2499986f64ec6450887989c76bd393fe51b83115b33409001448a3cd4`.
Executable: `scripts/review-r7-white-dress-detail.ts --apply`.

Local `stage-a-r6/` holds whole-body and face observations; front/profile face
and oblique body were inspected. Ears now have recognizable rim/interior relief,
and fingers are separate. Nose underside shows a conspicuous dark patch that
requires correction. `scripts/observe-r7-character-locally.ts --white-dress
--hand` also derives a closeup from actual hand vertices without source edits,
stored in `stage-a-r6-hand/`. These improvements do not establish likeness or
Stage A acceptance; hair, costume, iris/texture work and final presentation remain.

## Revision 5 applied; source capacity now a demonstrated authoring bottleneck

Studio Copilot proposal `changeset:3e9f74c4-27b4-4ba8-8608-7f328f3de4f2`
was reviewed and applied using `scripts/review-r7-white-dress-revision.ts --r5
--apply`. It changes 83 positions, preserving topology, material definitions and
both eye sphere parts. Source hash:
`1ad99d415a1a471026e03b103a3cca7e70c6d1a0964719177b570ba83e68091a`.
Local `stage-a-r5/` holds bound body and face observations. Review-script lint
passes. This remains an intermediate clay model, not accepted character art.

The real author explicitly reports insufficient capacity for finer ear topology.
Before R5 the source occupied 1,999,217 bytes for only 1,546 control vertices and
1,578 faces (compact JSON was 1,095,992 bytes). `MODEL_LIMITS.sourceBytes` and
the persisted build-job reader still impose 2,000,000, while control-mesh source
allows 16,000,000. This mismatch is a genuine blocker to detailed head/hair/dress
authoring, not proof that the existing cage is sufficient. Fix the document and
job-budget contract with bounded construction/recovery/transaction evidence
before asking Copilot to add significant topology. No budget was changed during
this authored proposal, preserving preview/application hash identity.

## Revision 4 applied: local topology rebuilt, visual acceptance still pending

Proposal `changeset:9f448ec0-74a0-43d6-84fa-c3c8da3a19cc` passed fixed hash,
one-file scope and exact reducer checks, then was applied through the normal
service. It adds 32 cage vertices / 24 faces, retains original vertex IDs and
materials, and modifies 64 original positions. Two existing smooth eye spheres
retain their geometry definition while changing transform. Source hash:
`ee52ad1bb9ad355fdd79741a914291712d2490c360384f56b9d716261f389eff`.
Executable review: `scripts/review-r7-white-dress-revision.ts --r4 --apply`.
Local `stage-a-r4/` includes four body and three face observations. Front and
profile were inspected: sockets are now more recessed, but heavy lower-lid
transitions and an angular ear flap remain. Blank eyes and generic facial shape
do not establish likeness. Head/body, hair, costume and final material work are
not accepted. Geometry authorship remains Studio bundled Copilot.

## Revision 3 applied; smooth normals verified, head structure still inadequate

Studio Copilot proposal `changeset:1c06a2a4-96fd-4c06-b31a-c92375f47806`
passed fixed proposal hash, source precondition, reducer and unchanged topology/
material checks. `scripts/review-r7-white-dress-revision.ts --r3 --apply` applied
64 cage position changes and updates to the two existing eye globes through the
normal approval/application service. Source hash:
`9585f777a0330b93249f6c828f5a9d7182625e46c08acecaadffeb768e544b12`.
Body (four views) and face (three views) evidence is in local `stage-a-r3/`.
Front/profile/oblique faces were inspected: eye normals are smooth, but eyes
remain convex pasted-on shapes, lower lids have irregular lobes and the ears
remain angular flaps. This is NOT visual acceptance or a finished head.

The sphere-normal option is now implemented and tested; see
`docs/architecture/R7-SPHERE-SMOOTH-NORMALS.md`. The earlier revision-2 entry
below records the historical diagnosis, not the current implementation state.
Typecheck and affected script lint pass. The next review asks for coherent local
socket/lid/ear topology, not another small position-only adjustment. The driver
now selects revision-3 evidence rather than stale revision-2 images.

The first attempt to start that next live revision was rejected by automatic
security review over sending private reference/project contents to OpenAI Codex.
After the owner explicitly confirmed these data, destination and R7-only private
use, the normal reviewed launch succeeded and resumed the same authored thread.
The new turn is running; this is not a completed proposal or visual acceptance.

## Revision 2 applied; sphere-normal limitation identified

Proposal `changeset:13285f8c-7035-4760-9571-5b64cd6a9b9a` was verified and
applied through the normal ChangeSet path. It retains all original vertices,
adds 32 cage vertices for eyelids/ears and two sphere eye parts, and changes 160
existing positions. The one-file source hash is now
`98948323b257672245fae8d9fa152def79d06f7f03725722dc320776af9c32a8`.
Local `stage-a-r2/` records body/face observations; front/profile/oblique face
images were inspected. Eyeballs protrude, lids appear as thick rings and ears
as outward cups: visual acceptance is still not achieved.

The visible eye faceting has a separate engine cause: `model-geometry.ts`'s
sphere path sends triangles through the shared helper, which assigns one face
normal to all three corners. Current eye geometry is sphere radius 1, 32 segments,
20 rings, nonuniformly scaled to eye proportions. More material work cannot
correct those flat normals. A compatibility-preserving smooth primitive-normal
option is the next engine change to implement and verify; it has NOT been
implemented by this evidence entry. Source shape/protrusion still needs Copilot
revision independently of the normal fix. Typecheck and review-script lint pass.

## Revision 1 applied and observed

Copilot proposal `changeset:b40c209e-eb4c-494c-ac4e-e2bc5b1cc0bc` was applied
after verifying its fixed hash, one-file scope, source precondition and exact
shared-reducer result. It changes 828 vertex positions only; all topology IDs,
connectivity, materials and other part settings remain unchanged. Source is now
`1d14b3a16462a236aaa68eadb443bb3aa280c690332f399f9159862333792a49`.
The executable review is `scripts/review-r7-white-dress-revision.ts` and local
bound evidence is `stage-a-r1/` under the project's authoring evidence directory.

Same-framing face front/profile and body oblique images were inspected. Nose
projection, broad facial ridges and shoulder ledges improved, but the face is
now too featureless; eyes/lids/ears and hands still require development. This is
an observed improvement, not a Stage A or owner acceptance. A follow-up review
requests intentional local facial volumes, fitted eyes/lids, ears and improved
wrist/palm/thumb silhouette without undoing the smoother cage. The driver now
attaches revision-1 images when present instead of sending stale baseline views.
Typecheck and affected review-script lint pass.

## First proposal applied; visual revision required

Actual proposal `changeset:2371b268-eb36-43f0-9bc1-5dfc070033cd` creates only
`models/character.model.json`. Its exact proposal/source hashes were verified
before normal approval/application. Source SHA-256:
`c0fe197ce1bcf0649e57124545a556516b09ed6c74e5915f84d3ac4515ca0d64`.
The source has one connected control cage, 1482 vertices and 12032 derived
triangles. Local front/side/oblique, face closeup and back-lit observations were
produced and inspected, with source hashes unchanged.

Stage A is not visually accepted: nose/profile and under-nose shape are too
angular, mouth/cheek features form broad ridges, shoulder/upper-arm junctions
have ledges, and hands remain simplified. A project-local review with these
specific defects was submitted to the same Studio Copilot thread for revision,
including the actual face closeups. Geometry remains authored by Studio Copilot;
the outer agent applied/reviewed, not sculpted. Hair, clothing, textures and final
visual acceptance have not been completed.

The owner selected the white-dress portrait and explicitly authorized a separate
project and transmission to their signed-in OpenAI Codex service for R7 only.
The new project is `work/r7-studies/r7-white-dress-study`; the previous project
under `work/projects/r7-character-study` is retained unchanged.

Actual Studio Codex thread: `01a08681-239d-7352-a955-de2ce37989db`.
Initial authoring turn: `01a08681-2ae6-7473-bd36-595e1399a809`.
Model selection: Astra / medium. Local authorship records are under the new
project's `.aigame/local/r7-authoring/`. A started turn is not proof of a model,
visual quality or delivery; inspect its eventual proposal and real observations.

## Startup issues and bounded fixes

- Windows repeatedly rejected atomic project-directory rename under
  `work/projects`. ACL inspection did not explain the failure; a fresh isolated
  template-directory rename succeeded. A speculative rename retry did not fix
  the original path and was removed. The same production ProjectManager workflow
  succeeded under the separate `work/r7-studies` parent. Root cause remains open;
  no permissions or running user processes were changed.
- The unmodified 10,336,110-byte reference exceeded the local 8 MiB attachment
  ceiling. Single-image limit is now 16 MiB, with the 20 MiB total unchanged.
  Exact byte snapshots, the 16 MiB boundary, overflow, total overflow, modality,
  path/junction protection and mutation isolation pass in
  `artifacts/p38-input-iKItr4`. This is a local transport allowance, not a claim
  that every provider supports arbitrary images.
- Codex did not retain the empty thread whose first attachment failed locally.
  The driver recovers only the white-dress bootstrap with no proposal-turn record
  and the explicit no-rollout error, using the public createConversation API.
  Successful creation previously left status=error and the old resume error;
  it now sets ready and clears that stale error. The resume-isolation test
  verifies no silent replacement on failure and recovery only after explicit
  createConversation. Typecheck and affected lint pass.

The submission used the original reference bytes, not a resized or generated
replacement. Copilot has read project information, the authoring brief and live
model.describe through MCP. Outer-agent work remains setup, engine fixes and
review; actual model geometry must come from the Studio Copilot proposal.
