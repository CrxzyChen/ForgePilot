# R7 material occlusion — in progress

Required behavior: standard glTF occlusionTexture on UV0, linear red-channel data,
strength in [0,1] with default one. Evaluate `1-strength+strength*sample.r` and
multiply only ambient illumination. G/B/alpha are ignored. Do not darken direct
light, emission or alpha coverage. Missing map is neutral. AO does not replace
cast shadows, geometry or environment reflection.

Native implementation now has an independent linear texture/sampler and strength
uniform inside material data group 3. It does not consume another vertex attribute
or a fifth bind group. Existing materials bind strength zero and retain old
appearance. The GLB reader retains image/sampler/strength, rejects missing UV0 and
invalid strength, and the upload cache distinguishes linear and sRGB allocations.

## Evidence and remaining slice

Native GPU test `native_occlusion_affects_only_ambient` passes 27 cases, using actual
final-color capture for diffuse, Toon and PBR. Evidence:
`<user-home>/AppData/Local/Temp/forgepilot-ao-13160-1788957919066936600`.
It checks linear midgray against the expected transfer function, strength zero and
half, ignored G/B/A, direct-light and emission invariance. This test supplies a
private texture binding, so it alone does not prove GLB upload or Studio authoring.

Real GLB decode/upload/capture also passes five cases in
`artifacts/p43-occlusion-native-OkrwCq` via `check-p43-occlusion-native.ts`.
The fixture writes standard glTF AO fields into a synthetic GLB and compares
captured RGB against the linear-red/strength equation and sRGB output transfer.
Black, white, midgray, zero and half strength agree within two output levels.
The native decoder test covers default strength one, zero, sampler preservation,
out-of-range rejection and AO-only missing UV0. Native build passes. This is not
evidence that public Studio import/export can yet author or round-trip AO.

Recipe 1.1 and reusable material schemas now accept
`occlusionTexture:{resourceId,strength?}`. Parsers reject invalid strength and old
recipe versions; shared material resolution overrides/removes the entire channel
without mutating the embedded source. Image dependency enumeration includes AO.
The exporter emits standard occlusionTexture with UV0 and explicit default strength.
`check-p43-occlusion-source.ts` verifies schema/parser agreement, source isolation,
zero preservation, dependency enumeration and removed shared-channel behavior.

WebGL model/Scene integration uses independent linear texture binding (unit 5)
with zero-strength white fallback. `p43-occlusion-native-HkQT88` covers 20 cases
across diffuse/Toon/PBR/emission using actual recipe parsing/export and native GLB
loading, plus WebGL geometry consumption. Forty covered-region comparisons pass;
worst mean RGB difference is 0.33334/255. Scene's resource fixture is synthetic,
not a proof of the production strict-import/resource-worker path. The earlier
`VEM024` test used internal geometry binding; the newer test no longer rewrites
exported GLB JSON. TypeScript, affected lint and Studio token contract pass.

Strict Studio import now retains AO image hash, UV0, sampler and strength, including
zero. Material fingerprints include these fields. Explicit base-color-only import
removes AO and reports `BASE_COLOR_ONLY:OCCLUSION_TEXTURE`; it is never silently
dropped by strict import. Derived imported geometry and re-export preserve the
channel. `p43-occlusion-roundtrip-5WGB1r` verifies strict round-trip, zero strength,
explicit conversion reporting and missing-UV/invalid-strength rejection.

The rebuilt import-resource Worker and real Scene adapter pass 20 cases against
native images in `p43-normal-resource-Q8xmyH`, including stale-hash rejection.
Worst interior RGB mean difference is 0.33334/255. This now covers production
resource decoding and texture upload, not only synthetic geometry bindings.
An initial test attempt used a decimal point in its request ID; the test identifier
was corrected to the permitted syntax without relaxing the worker contract.

Imported AO editing is now available through `material.texture` with
`channel:occlusionTexture` and verified image resource/hash, plus
`material.occlusion-strength` in [0,1]. Replacement preserves sampler and strength,
including zero; adding a channel defaults strength to one. Null removes the map.
`p43-occlusion-import-fAXpgX` verifies bundled MCP preview without writes, invalid
atomicity, replacement/reimport retaining zero, built Worker/export preservation,
removal and exact descriptor rollback, with original GLB bytes unchanged.

`p43-occlusion-shared-RD0zCC` publishes two consumers of one shared AO material.
Bundled MCP preview does not write, application requires the configured approval,
editing strength invalidates both publications, and exact rollback restores both.
Changing the AO image bytes prevents either consumer remaining ready; restoring
the exact bytes restores ready status. This is real shared-material and publication
evidence, not a packaged executable or a user-approved character.

Shared material and imported-model AO controls now use existing Studio form
primitives and revision-checked transactions. `check-p43-occlusion-ui.ts` runs
against copies of the synthetic projects above, never a private character.
`p36-model-document-ui-T9eYok` (shared) and `p36-model-document-ui-KADr82` (import)
verify zero preservation, invalid-strength rejection, preview without writes,
removal/restoration, and real computed styles at 960×640 / 100% and 150% zoom.
Imported removal disables strength and exact rollback restores descriptor bytes.
Both 150% captures were inspected: controls remain readable and styled; the
existing narrow center-workspace composition remains cramped, not fixed by this
change. Scoped rubric score is 8/10 (hierarchy 1, surfaces 2, typography 2,
states 2, finish 1); this is not overall-shell or character visual acceptance.
Typecheck, Electron build and Studio UI contract pass. Template authoring/import
Skills now explain AO data, zero preservation and the publication boundary.

`check-p44-shadow-package.ts --ao` now verifies shared-material editing,
invalidation, republishing and actual packaged Player rendering. The emitted ZIP
was extracted into a fresh directory and produced an identical capture. Strength
one versus zero changed 112892 covered pixels by more than 20 red levels in
`p44-shadow-package-04qnLV`. The initial `upM9au` attempt failed because the reused
normal fixture's red channel was 230, producing less than the test's 20-level
threshold. The synthetic setup now explicitly uses linear R=128; no rendering
code or acceptance threshold was weakened. This is same-machine evidence only.
Both template Skills pass the skill validator in Python UTF-8 mode.

Still required: actual Copilot use of the channel in the character workflow and
final cross-consumer character visual acceptance. Do not mark P43 or R7 complete
on these synthetic tests.
