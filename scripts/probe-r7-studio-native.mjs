import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';

// Launch the actual product main/preload/renderer and invoke its public desktop
// API. No mocked broker, copied credentials or substitute project authoring.
const root = resolve('work/r7-toolchain/signal-lantern');
const evidence = join(root, '.aigame/local/r7-native');
const retryUv = process.argv.includes('--author-uv-retry');
const authorTexture = process.argv.includes('--author-texture');
const runTexture = process.argv.includes('--run-texture');
const reviewTexture = process.argv.includes('--review-texture');
const retryReview = process.argv.includes('--review-texture-pixels');
const bindTexture = process.argv.includes('--bind-texture');
const verifyRuntimePixels = process.argv.includes('--verify-runtime-pixels');
const deliveryAudit = process.argv.includes('--delivery-audit');
const deliveryFinish = process.argv.includes('--delivery-finish');
const packageRelocated = process.argv.includes('--delivery-package-relocated');
const verifyRelocated = process.argv.includes('--delivery-verify-relocated');
const packageRetry =
  process.argv.includes('--delivery-package-retry') ||
  packageRelocated ||
  verifyRelocated;
const authorUv =
  process.argv.includes('--author-uv') ||
  retryUv ||
  authorTexture ||
  reviewTexture ||
  retryReview ||
  bindTexture ||
  verifyRuntimePixels ||
  deliveryAudit ||
  deliveryFinish ||
  packageRetry;
const stage = verifyRelocated
  ? 'delivery-verify-relocated-1'
  : packageRelocated
    ? 'delivery-package-relocated-1'
    : packageRetry
      ? 'delivery-package-retry-1'
      : deliveryFinish
        ? 'delivery-finish-1'
        : deliveryAudit
          ? 'delivery-audit-1'
          : verifyRuntimePixels
            ? 'runtime-pixels-1'
            : bindTexture
              ? 'texture-bind-1'
              : retryReview
                ? 'texture-review-pixels-1'
                : reviewTexture
                  ? 'texture-review-1'
                  : authorTexture
                    ? 'texture-1'
                    : retryUv
                      ? 'uv-retry-1'
                      : 'uv';
const submittedPath = join(evidence, `${stage}-submitted.json`);
if (authorUv)
  assert(
    !existsSync(submittedPath),
    'Inspect the existing UV turn; do not duplicate it.',
  );
mkdirSync(evidence, { recursive: true });
process.env.AIGAME_STUDIO_ROOT = resolve('.');
process.env.AIGAME_STUDIO_USER_DATA ??= join(app.getPath('appData'), 'AI Game Studio');
process.env.AIGAME_STUDIO_OPEN_PROJECT = root;
app.on('browser-window-created', (_event, window) => {
  window.setFocusable(false);
  window.webContents.once('did-finish-load', () => {
    void (async () => {
      try {
        const result = await window.webContents
          .executeJavaScript(`(async () => {
          const api = window.aiGameStudio;
          const unwrap = (result) => { if (!result.ok) throw new Error(JSON.stringify(result.error)); return result.value; };
          const project = unwrap(await api.projects.current());
          const state = unwrap(await api.codex.getState());
          const providers = unwrap(await api.workspace.assetJobs.providers());
          const credentials = unwrap(await api.settings.credentials.list()).map(({ id, provider, label }) => ({ id, provider, label }));
          return { projectRoot: project?.root, state: {
            status: state.status, threadId: state.threadId, authenticated: !!state.account,
            permission: state.permission, developmentPolicy: state.developmentPolicy,
            turnStatus: state.activeTurn?.status,
          }, providers, credentials };
        })()`);
        assert.equal(resolve(result.projectRoot), root);
        assert(result.state.authenticated);
        assert.notEqual(result.state.turnStatus, 'inProgress');
        writeFileSync(
          join(evidence, 'installed-profile-preflight.json'),
          JSON.stringify(result, null, 2),
        );
        writeFileSync(
          join(evidence, 'installed-profile-preflight.png'),
          (await window.webContents.capturePage()).toPNG(),
        );
        console.log(JSON.stringify(result));
        if (runTexture) {
          const jobId = 'asset-job:1532f06e-a8b1-4592-82c8-6ace3a378da8';
          const outcome = await window.webContents
            .executeJavaScript(`(async () => {
            const api = window.aiGameStudio.workspace.assetJobs;
            const unwrap = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.value; };
            const job = unwrap(await api.list()).find(j => j.id === ${JSON.stringify(jobId)});
            if (!job || job.providerId !== 'openai' || job.modelId !== 'gpt-image-2' || job.variants !== 1 || job.parameters.size !== '1024x1024' || job.parameters.background !== 'opaque') throw new Error('Unexpected texture job scope');
            if (job.status !== 'awaitingApproval' || job.attempts !== 0) throw new Error('Inspect existing execution; refusing a duplicate paid attempt');
            return unwrap(await api.run(job.id));
          })()`);
          writeFileSync(
            join(evidence, 'texture-1-run-result.json'),
            JSON.stringify(outcome, null, 2),
          );
          console.log(
            JSON.stringify({
              jobId: outcome.id,
              status: outcome.status,
              attempts: outcome.attempts,
              candidates: outcome.candidates,
              error: outcome.error,
            }),
          );
          assert.equal(outcome.status, 'awaitingReview');
          assert.equal(outcome.candidates.length, 1);
        }
        if (authorUv) {
          assert.equal(
            result.state.threadId,
            '01a08f0e-6968-7511-b507-6014b6a3e7ac',
          );
          const prompt = `Continue the signal-lantern workflow in the actual Studio desktop session. The host has applied your geometry revision changeset:d0d14197-8e32-45df-8130-7a7261ae5ec8. Five native views confirm the lens patches disappeared and the socket collars are more rounded. Now complete the UV correction you identified: inspect saved sources/current tools, use UV checker observations, fix perimeter texel-density distortion, give the lens sensible texel allocation and isolate hardware UV islands where useful. Choose a practical material/texture strategy for a real game prop, retain geometry/material appearance and stable identities where possible. You now have project-auto authority for validated project content: preview, propose, change.authorize and change.apply through the desktop bridge are permitted. Never direct-write files or use shell to bypass transactions. Observe the actual applied result from multiple views and inspect checker evidence; revise if needed, do not claim visual success merely because commands pass. Record exact changeset IDs, source hashes, observations, remaining limitations and a concrete specification for one subsequent original Image 2 base-color texture. Do not call paid generation in this UV turn; no scene publication or package claims yet. Follow the project's skills, but discover live capabilities if template guidance is stale.`;
          const correctedPrompt =
            prompt.replace(
              'preview, propose, change.authorize and change.apply through the desktop bridge are permitted',
              'preview and change.propose are permitted; change.propose automatically asks the host policy for authorization and returns the resulting status. There is NO public change.authorize tool. Use change.apply on an approved proposal',
            ) +
            '\nThe prior UV turn was interrupted by the supervisor after an incorrect host instruction caused a search for a nonexistent public authorization tool. No computer UI or shell is needed. The latest model.observe now supports diagnostic:"uv-checker" in addition to normal views/lighting/focus. This applies a read-only emissive 16-cell UV0 checker to the disposable GLB, forcing opaque double-sided diagnostic rendering without any material/source/manifest writes. It is not normal appearance and does not automatically prove overlap or art quality. Use it for before/after texel-density inspection. Discover the live schema; if an interface is actually absent, report that specific gap rather than seeking a desktop-control workaround.';
          const texturePrompt = `Continue the same signal-lantern project in Studio. Inspect the applied UV result and your previous texture specification. Use the actual desktop asset tools and existing project image route to request ONE original game-prop shell base-color texture: inspect asset.provider_health and asset.estimate, confirm OpenAI gpt-image-2 is selected and available, then asset.generate with variants:1, PNG, 1024x1024, medium quality and opaque background. The user explicitly authorized paid resource APIs for this R7 project. Compose a usable UV-aware base-color texture prompt based on the actual mapped housing and your earlier specification, not a rendered illustration of a lantern; avoid baked lights/shadows, text, watermarks and unrelated IP. This is a game prop surface, not Studio UI. Do not use CLI, shell, outside APIs, replacement credentials or placeholder assets. If the configured generation policy returns awaitingApproval, stop and report its exact job ID; the authorized supervisor will execute that same job through the normal Studio API without asking the user again. Never duplicate or retry a possibly executed paid request. If generation completes, inspect the candidate and use asset.recommend with visual reasons, then report the next review/import/material-binding step. Do not select/import by fabricating provenance, and do not claim binding or packaging already happened.`;
          const reviewPrompt = `Continue the existing signal-lantern project. Your texture job asset-job:1532f06e-a8b1-4592-82c8-6ace3a378da8 completed through the actual desktop broker in exactly one execution. Inspect its existing candidate candidate:9ad22fa9-607c-4d6e-af8b-0e2a8066d978 using asset.inspect_candidate and view the returned pixels, compare with your texture specification, then record asset.recommend with concrete visual reasons and limitations. Do not regenerate or retry. Identify the exact material binding plan, source guards, desired white tint, sRGB sampling and validation/observation steps. The generated PNG is not yet imported; do not invent a resource ID or bypass review/import. Use current public tools and report any missing capability. You may propose a guarded import if the public workflow supports it, but do not invent human review receipts. The supervisor has user-delegated test-media review authority; distinguish that from a human manually inspecting the image. No shell/UI simulation is needed. Do not claim final appearance until the actual material binding has been observed.`;
          const bindingPrompt = `Continue the real signal-lantern workflow. The supervisor has imported your reviewed PNG through the normal broker/ChangeSet services with an exact-proposal user-delegated review receipt, NOT manual human acceptance. Import changeset:41be8800-b840-4177-9a0d-0cd7188e7656; actual registered image resource r7-signal-lantern:asset/signal-lantern-shell-basecolor; PNG SHA256 fb6d24a4d5e8ffd1306b19867099f58ee14af4ca7a5f8240473db398f60f21b8. Re-query current resource/material/manifest source guards rather than trusting stale hashes. Bind this actual image to ochre-shell.material.json baseColorTexture and white baseColor [1,1,1,1] together, preserving other material factors. Preview/propose/apply through existing project-auto policy; do not direct-write or fabricate approvals. Observe the actual applied model in multiple matched normal views, seam close-ups and practical viewing distance. Inspect the returned images; decide whether the golden-orange color/grain concerns warrant a material adjustment and iterate if needed, without additional generation by default. Once the bound prop is technically and visually suitable for a toolchain demo, publish its model resource and bind it in the existing main 3D scene using stable IDs; configure a usable camera/light if needed. Validate/run/test using public engine tools, then create a local game package if the toolchain supports it and report actual evidence/limitations. No GitHub/public release. No claim of user final acceptance. If a precise interface or authorization is missing, report it with the existing proposal/job ID instead of inventing a fallback. Keep all original editable model/material sources and generation provenance.`;
          const runtimePrompt = `Continue the existing signal-lantern delivery validation. The host fixed runtime.capture_frame, runtime.read_observation, runtime.navigate_checkpoint and runtime.compare_player to return hash-verified native MCP PNG image blocks, and build.verify_package/build.read_verification now return receipt-bound native-window PNG pixels too. Reinspect the existing runtime observation observation:d91e788f827f3e9d9692de5f and existing package verification through these public tools; no local viewer or shell workaround. Inspect the images directly, then use a shared checkpoint to compare Studio and Player views where supported. Record visual differences honestly, rather than inferring parity from hashes/state counts. The previous build report's engineVersion 0.3.0-preview.1 was an MCP fallback bug; MCP now defaults to the current repository version. Rebuild the local release package, confirm current version 0.4.0-preview.1, verify its exact returned ZIP hash and inspect its returned native screenshot. Preserve editable sources/provenance; do not regenerate texture, invent license grants, or externally publish. Report remaining technical/visual issues and exact artifacts. If your earlier gap-report proposal is now obsolete, do not claim it was applied or delete history. No user final acceptance is implied.`;
          const deliveryPrompt = `Continue this ORIGINAL signal-lantern project/thread through the Studio public tools. R7 character acceptance is cancelled; this is the original non-character prop. Inspect current model resource, editable recipe/material/image dependencies, your actual prior authorship and generation provenance. Create a concise project delivery/source record through shared project.file.create/write and validated ChangeSets (not direct shell writes). Distinguish original Copilot-authored geometry/materials from the gpt-image-2 provider-output texture; preserve exact resource IDs/hashes, generation job/candidate and delegated-review records. Model license remains unspecified: record that no public redistribution license has been granted and this remains a private development test; do not invent an SPDX license, legal permission, user acceptance or manual-human review. Retain obsolete unapplied proposals as history. The engine now returns exportCompatibility in model.resource.query for CURRENT authoring source; publish previews/persisted settings include it and release packages include MODEL-EXPORT-COMPATIBILITY.json for reachable models. Re-query current hashes, preview/propose/review/apply resource republication using configured project-auto authority, preserving source geometry, UV and material appearance. Build a local release with current engine version and inspect the exact package verification screenshot through public tools. Confirm editable sources and all image/material dependencies are intact, list known visual/runtime/export limitations and exact outputs; do not regenerate assets or externally publish. Do not claim independent-machine validation. If a capability is unavailable or data cannot be verified, report that fact rather than patching around shared tools.`;
          const deliveryFinishPrompt = `Continue the exact existing R7 signal-lantern delivery work, do not repeat authorship or generation. Re-read proposal changeset:66b0b2cd-85ed-45f3-b137-91b5546d08be: the host independently inspected its durable state after the prior turn and it is now approved with project-policy authority; expected proposalHash c4711c0fa8bbdbc5dd183543f3b0420e8a03fee89bc5d5b3ee4a4dfc758bd6c9. Inspect/revalidate and apply through change.apply if it is still approved and unchanged, without inventing another approval. The documentation proposal changeset:67af3dc3-4ea2-4886-aa96-59b051449650 remains awaitingApproval because generic docs/ files are outside the current automatic project-content policy. Keep it as unapplied history, do not change policy. Its content is a pure resource origin/delivery JSON, not agent instructions: inspect it and create an equivalent honest source record at assets/provenance/signal-lantern-delivery-source.json through project.create_file and the normal configured ChangeSet path, with current hashes/statuses. Do not describe the old docs proposal as applied. Preserve unspecified model license, provider-output texture provenance and private development/no public redistribution authorization. Then re-query current source/material/image/resource state, run existing tests, build the current local release including MODEL-EXPORT-COMPATIBILITY.json, verify the exact ZIP and directly inspect the returned native screenshot. No regeneration, geometry edits, external publication or independent-machine claims. Record exact outputs and actual reviewer participation. If tools return slowly, read durable current proposal state rather than treating an earlier awaitingApproval snapshot as final.`;
          const packageRetryPrompt = `Continue the original R7 signal-lantern task from its exact failed build step. The host added bounded Windows output-cleanup retries, verified target paths and a structured BUILD_OUTPUT_BUSY error instead of raw ENOTEMPTY. No other authoring is requested. Confirm the existing delivery/source file and resource republication remain applied with unchanged recipe/material/image/GLB hashes. Invoke the normal public release build tool, then inspect its CURRENT report including MODEL-EXPORT-COMPATIBILITY.json; never use the old saved report as evidence of this new build. If the build succeeds, verify its exact ZIP and inspect the returned native screenshot through public tools, report hash, receipt, source preservation and visual limitations. If it still fails, return the exact structured code/path/details and do not repeatedly retry or delete outputs with shell commands. Do not rewrite source/provenance, regenerate media, approve old docs proposals, claim independent environment or publicly release. All authored work remains the original Copilot project.`;
          const verifyRelocatedPrompt = `Continue the exact original R7 delivery verification. Do NOT rebuild or regenerate. The existing successful relocated release ZIP hash is 58219bf1774e01aa05662b5a4a6d0a6ddbc435877c47f2f34d9d2f2bdb93841e, under out/windows-release/build-8WbJnI. The host independently matched all nine payload file hashes, the original PNG embedded in GLB and the source-record export report. The public verifier is now fixed to accept only canonical or single-level build-XXXXXX engine output directories while retaining project revision/hash, trusted Player, symlink and archive safeguards. Re-read the CURRENT build report, verify the exact existing ZIP through build.verify_package, directly inspect its returned native screenshot and report receipt/frame hash and visual limitations. Preserve all existing source, approvals, provenance and old output directories. No new generation, no new build, no source edit, no independent-machine or user-acceptance claim, no public release. If it fails, report the actual error without claiming success.`;
          const effectivePrompt = verifyRelocated
            ? verifyRelocatedPrompt
            : packageRetry
              ? packageRetryPrompt +
                (packageRelocated
                  ? '\nUpdate: the previous EPERM is persistent. The host now preserves that inaccessible output and builds in a fresh generation directory, reporting BUILD_OUTPUT_RELOCATED. This does not change permissions, kill processes or bypass authorization. Use the exact NEW outputDirectory/zipPath/report hash for verification; never assume the old canonical path. Run the public build once and inspect its returned result.'
                  : '')
              : deliveryFinish
                ? deliveryFinishPrompt
                : deliveryAudit
                  ? deliveryPrompt
                  : verifyRuntimePixels
                    ? runtimePrompt
                    : bindTexture
                      ? bindingPrompt
                      : reviewTexture || retryReview
                        ? reviewPrompt +
                          (retryReview
                            ? '\nThe preceding review could only inspect metadata. The host has now fixed asset.inspect_candidate to return hash-verified PNG/JPEG/WebP pixels as native MCP image content. Re-inspect the SAME existing candidate through this tool; no shell viewer is required. If the returned result contains an image, inspect it directly before updating the prior hold recommendation. If pixels still do not arrive, report the exact transport gap without claiming visual review.'
                            : '')
                        : authorTexture
                          ? texturePrompt
                          : correctedPrompt;
          const started = await window.webContents
            .executeJavaScript(`(async () => {
            const api = window.aiGameStudio;
            const unwrap = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.value; };
            const state = unwrap(await api.codex.getState());
            if (!state.models.find(m => m.model === 'gpt-6-astra')?.supportedReasoningEfforts.some(e => e.reasoningEffort === 'medium')) throw new Error('Astra/medium unavailable');
            if (state.developmentPolicy.mode !== 'project-auto') unwrap(await api.codex.setDevelopmentPolicy({ projectRoot: ${JSON.stringify(root)}, mode: 'project-auto', expectedRevision: state.developmentPolicy.revision }));
            // setDevelopmentPolicy already projects the runtime permission.
            // Legacy setPermission('on-request') would reset policy to manual.
            unwrap(await api.codex.setModel('gpt-6-astra', {projectRoot: state.projectRoot, threadId: state.threadId}));
            unwrap(await api.codex.setReasoningEffort('medium', {projectRoot: state.projectRoot, threadId: state.threadId}));
            return unwrap(await api.codex.startTurn('agent', ${JSON.stringify(effectivePrompt)}, [], null, {projectRoot: state.projectRoot, threadId: state.threadId}));
          })()`);
          const turnId = started.activeTurn?.id;
          assert(turnId);
          writeFileSync(
            submittedPath,
            JSON.stringify(
              {
                threadId: started.threadId,
                turnId,
                prompt: effectivePrompt,
                launch:
                  'actual Electron main/preload/renderer and desktop broker',
              },
              null,
              2,
            ),
          );
          let last = '';
          for (;;) {
            const reply = await window.webContents.executeJavaScript(
              'window.aiGameStudio.codex.getState()',
            );
            assert(reply.ok, JSON.stringify(reply.error));
            const state = reply.value;
            const progress = {
              threadId: state.threadId,
              turnId: state.activeTurn?.id,
              status: state.activeTurn?.status,
              activities: state.activeTurn?.activities.length,
              pendingApprovals: state.pendingApprovals,
              error: state.error,
            };
            const line = JSON.stringify(progress);
            if (line !== last) {
              console.log(line);
              last = line;
            }
            writeFileSync(
              join(evidence, `${stage}-state.json`),
              JSON.stringify(progress, null, 2),
            );
            if (
              state.activeTurn?.id === turnId &&
              state.activeTurn.status !== 'inProgress'
            ) {
              writeFileSync(
                join(evidence, `${stage}-terminal.json`),
                JSON.stringify(
                  {
                    threadId: state.threadId,
                    turn: state.activeTurn,
                    error: state.error,
                  },
                  null,
                  2,
                ),
              );
              writeFileSync(
                join(evidence, `${stage}-terminal.png`),
                (await window.webContents.capturePage()).toPNG(),
              );
              assert.equal(state.activeTurn.status, 'completed');
              console.log(state.activeTurn.text);
              break;
            }
            assert.notEqual(state.status, 'error', state.error ?? undefined);
            await new Promise((resolveWait) => setTimeout(resolveWait, 1000));
          }
        }
        await window.webContents.executeJavaScript(
          'window.aiGameStudio.window.close()',
        );
      } catch (error) {
        console.error(error);
        app.exit(1);
      }
    })();
  });
});
await import(pathToFileURL(resolve('dist/electron/main/main.js')).href);
