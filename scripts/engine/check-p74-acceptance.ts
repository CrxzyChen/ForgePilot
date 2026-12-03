import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import contract from '../../docs/design/R12-SPACE-RESOURCE-CONTRACT.json' with { type: 'json' };
import type { FunctionalPlan } from '../../lib/engine-development.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { retainedRustAssertions } from './rust-preservation.ts';
import { closingRevalidationArguments } from './closing-revalidation.ts';
import {
  verifiedRustRegression,
  rustInputs,
} from '../r10/architecture-rust-regression.ts';
import { validateFrameworkSources } from '../r10/architecture-guard.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { referenceMachine } from './reference-machine.ts';
import { createSpaceResourceDeliveryFixture } from './space-resource-delivery-fixture.ts';

type Receipt = {
  task: string;
  identity: string;
  status: string;
  scope: string;
  cases: Array<{ id: string; status: string; details: unknown }>;
  failures: unknown[];
  skips: unknown[];
  changedInputs: unknown[];
  hashes: Record<string, string>;
  sourceSnapshots: Record<string, string>;
  artifactHashes: Record<string, string>;
};
type Measurement = {
  timing: number[];
  p95: number;
  p99: number;
  cpuMsPerTick: number;
  peakRssBytes: number;
  warmRssGrowthBytes: number;
  spatialWork: {
    index2d_updates: number;
    index3d_updates: number;
    query_calls: number;
    max_query_visited_nodes: number;
    max_query_tested_leaves: number;
    overflowed: boolean;
  };
  worldWork: { full_world_snapshots: number };
  work: { module_compilations: number };
};
type GpuFixture = {
  status: string;
  objects: number;
  sharedMeshes: number;
  sharedImages: number;
  coldReadyMs: number;
  warmWork: number[];
  ticks: unknown[];
  cycles: Array<{ releasedGpuPayloadBytes: number; readyMs: number }>;
  generations: Array<{ generation: number; work: number[] }>;
  residentGpuPayloadBytes: number;
  lastReferenceGpuPayloadBytes: number;
  warmRssBytes: number;
  hotRssBytes: number;
  cycleRssBytes: number;
};
type WindowReport = {
  status: string;
  failures: unknown[];
  skips: unknown[];
  exitCode: number;
  processToFirstPresentMs: number;
  closeMs: number;
  inputP95Ms: number;
  samples: unknown[];
  presentGapP95Ms: number;
  warmMemory: { rssBytes: number };
  hotMemory: { rssBytes: number; peakRssBytes: number };
  player: {
    framesPresented: number;
    drawableCount: number;
    frameTimings: Array<{ hostRenderMs: number }>;
    gpuFrameTimings: {
      status: string;
      readback: string;
      scope: string;
      samples: Array<{ frame: number; renderPassMs: number }>;
    };
    staticMeshResources: {
      adapter: string;
      residentMeshes: number;
      residentStandaloneTextures: number;
      combinedStaticGpuPayloadBytes: number;
      work: {
        read_attempts: number;
        decoded_models: number;
        gpu_uploads: number;
      };
      textureWork: {
        read_attempts: number;
        decoded_images: number;
        gpu_uploads: number;
      };
      cpuResourcePool: {
        worker_limit: number;
        queue_capacity: number;
        active: number;
        queued: number;
      };
    };
  };
};
const plan = readJson<FunctionalPlan>(
  'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
);
const round = plan.rounds.find((r) => r.code === 'R12')!;
const paths = round.tasks.slice(0, 5).flatMap((t) => t.evidence);
const receipts = paths.map((path) => ({
  path,
  report: readJson<Receipt>(path),
}));
mkdirSync('artifacts/engine-functional/r12-acceptance', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r12-acceptance/run-'),
);
const fixture = createSpaceResourceDeliveryFixture(scratch);
const player = resolve('target/release/ai-game-player.exe');
const artifacts: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(scratch, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  artifacts.push(path);
  return value;
}
function walk(root: string) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile())
    .map((item) => join(item.parentPath, item.name));
}
function verify(path: string, receipt: Receipt) {
  assert.equal(receipt.identity, contract.identity);
  assert.equal(receipt.status, 'PASS');
  assert.deepEqual(receipt.failures, []);
  assert.deepEqual(receipt.skips, []);
  assert.deepEqual(receipt.changedInputs, []);
  assert.deepEqual(
    receipt.cases.map((c) => c.id),
    [1, 2, 3, 4].map((n) => `${receipt.task}-C${n}`),
  );
  assert(receipt.cases.every((c) => c.status === 'PASS'));
  for (const [file, hash] of Object.entries(receipt.hashes))
    assert.equal(
      hashFile(
        receipt.scope === 'BASELINE'
          ? resolve(dirname(path), receipt.sourceSnapshots[file])
          : file,
      ),
      hash,
      `${receipt.task}: stale ${file}`,
    );
  for (const [file, hash] of Object.entries(receipt.artifactHashes))
    assert.equal(hashFile(file), hash, `Changed raw artifact ${file}`);
}
function receipt(task: string) {
  const entry = receipts.find((item) => item.report.task === task);
  assert(entry, `${task} evidence not installed`);
  verify(entry.path, entry.report);
  return entry.report;
}
function p95(values: number[]) {
  assert.equal(values.length, 600);
  assert(values.every((n) => Number.isFinite(n) && n >= 0));
  return [...values].sort((a, b) => a - b)[569]!;
}
await runEngineGate(
  'R12',
  contract.identity,
  'P74-02',
  'ACCEPTANCE',
  [
    {
      id: 'P74-02-C1',
      run() {
        assert.equal(receipts.length, 5);
        assert.deepEqual(
          receipts.map((item) => item.report.task),
          ['P72-01', 'P72-02', 'P73-01', 'P73-02', 'P74-01'],
        );
        for (const item of receipts) verify(item.path, item.report);
        return raw('functional-case-coverage', {
          tasks: receipts.map((item) => ({
            task: item.report.task,
            report: item.path,
            cases: item.report.cases.map((c) => c.id),
          })),
          requiredCases: 20,
          failures: [],
          skips: [],
          baselineIsNotFeatureQualification: true,
        });
      },
    },
    {
      id: 'P74-02-C2',
      run() {
        const hardware = referenceMachine();
        assert.equal(hardware.id, contract.budgets.referenceMachineId);
        raw('current-reference-machine', hardware);
        const spatial = receipt('P73-01');
        const spatialRaw = (spatial.cases[3]!.details as { raw: string }).raw;
        const { measurements } = readJson<{ measurements: Measurement[] }>(
          spatialRaw,
        );
        assert.equal(measurements.length, contract.fixture.repetitions);
        for (const m of measurements) {
          assert.equal(m.timing.length, contract.fixture.ticks);
          assert(m.p95 <= contract.budgets.tickElapsedP95Ms);
          assert(m.p99 <= contract.budgets.tickElapsedP99Ms);
          assert(m.cpuMsPerTick <= contract.budgets.meanProcessCpuMsPerTick);
          assert(
            m.peakRssBytes <= contract.budgets.runtimePeakRssMiB * 1024 ** 2,
          );
          assert(
            m.warmRssGrowthBytes <=
              contract.budgets.warmRssGrowthMiB * 1024 ** 2,
          );
          assert.equal(m.worldWork.full_world_snapshots, 0);
          assert.equal(m.work.module_compilations, 1);
          assert.equal(m.spatialWork.query_calls, 720 * 3);
          for (const updates of [
            m.spatialWork.index2d_updates,
            m.spatialWork.index3d_updates,
          ])
            assert.equal(updates, 1024 + 64 * 720);
          assert(
            m.spatialWork.max_query_visited_nodes <=
              contract.budgets.work.localQueryMaxVisitedNodes,
          );
          assert(
            m.spatialWork.max_query_tested_leaves <=
              contract.budgets.work.localQueryMaxTestedLeaves,
          );
          assert.equal(m.spatialWork.overflowed, false);
        }
        const resources = receipt('P73-02');
        const gpuPath = Object.keys(resources.artifactHashes).find((path) =>
          path.endsWith('r12-gpu-result.json'),
        );
        assert(gpuPath, 'Actual GPU fixture required');
        const gpu = readJson<GpuFixture>(gpuPath);
        assert.equal(gpu.status, 'PASS');
        assert.equal(gpu.objects, contract.fixture.objects);
        assert.equal(gpu.sharedMeshes, contract.fixture.sharedMeshes);
        assert.equal(gpu.sharedImages, contract.fixture.sharedTextures);
        assert.deepEqual(gpu.warmWork, [4, 4, 4, 8, 8, 8]);
        assert(gpu.coldReadyMs <= contract.budgets.coldResidentReadyMs);
        assert.equal(gpu.ticks.length, contract.fixture.ticks);
        assert.equal(gpu.cycles.length, contract.fixture.releaseCycles);
        for (const cycle of gpu.cycles) {
          assert.equal(cycle.releasedGpuPayloadBytes, 0);
          assert(cycle.readyMs <= contract.budgets.coldResidentReadyMs);
        }
        assert.deepEqual(
          gpu.generations.map((g) => g.generation),
          [1, 2, 3, 4],
        );
        for (const generation of gpu.generations.slice(1))
          assert.deepEqual(generation.work, [4, 4, 4, 8, 8, 8]);
        assert.equal(gpu.lastReferenceGpuPayloadBytes, 0);
        assert(
          gpu.residentGpuPayloadBytes <=
            contract.resources.limits.gpuPayloadBytes,
        );
        assert(
          gpu.hotRssBytes - gpu.warmRssBytes <=
            contract.budgets.warmRssGrowthMiB * 1024 ** 2,
        );
        assert(
          gpu.cycleRssBytes - gpu.hotRssBytes <=
            contract.budgets.postCycleRssGrowthMiB * 1024 ** 2,
        );
        const output = join(scratch, 'ordinary-window');
        const run = spawnSync(
          'python',
          [
            'scripts/engine/check-resource-window.py',
            player,
            fixture.packagePath,
            output,
          ],
          {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 120000,
            maxBuffer: 8 * 1024 * 1024,
          },
        );
        raw('window-command', {
          command: [
            'python',
            'scripts/engine/check-resource-window.py',
            player,
            fixture.packagePath,
            output,
          ],
          exit: run.status,
          error: run.error?.message,
          stdout: run.stdout,
          stderr: run.stderr,
        });
        // Preserve the samples and diagnostics even when a window budget fails.
        artifacts.push(...walk(output));
        const window = readJson<WindowReport>(join(output, 'result.json'));
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert.equal(window.status, 'PASS');
        assert.deepEqual(window.failures, []);
        assert.deepEqual(window.skips, []);
        assert.equal(window.exitCode, 0);
        assert.equal(window.samples.length, contract.fixture.windowInputEvents);
        assert(window.inputP95Ms <= contract.budgets.inputToVisibleP95Ms);
        assert(window.closeMs <= contract.budgets.closeMs);
        assert(
          window.processToFirstPresentMs <=
            contract.budgets.coldResidentReadyMs,
        );
        assert(
          window.hotMemory.peakRssBytes <=
            contract.budgets.playerPeakRssMiB * 1024 ** 2,
        );
        assert(
          window.hotMemory.rssBytes - window.warmMemory.rssBytes <=
            contract.budgets.warmRssGrowthMiB * 1024 ** 2,
        );
        assert.equal(window.player.framesPresented, 720);
        const resident = window.player.staticMeshResources;
        assert.equal(resident.residentMeshes, 4);
        assert.equal(resident.residentStandaloneTextures, 8);
        assert.deepEqual(resident.work.read_attempts, 4);
        assert.equal(resident.work.decoded_models, 4);
        assert.equal(resident.work.gpu_uploads, 4);
        assert.equal(resident.textureWork.read_attempts, 8);
        assert.equal(resident.textureWork.decoded_images, 8);
        assert.equal(resident.textureWork.gpu_uploads, 8);
        assert(
          resident.combinedStaticGpuPayloadBytes <=
            contract.resources.limits.gpuPayloadBytes,
        );
        assert.equal(resident.cpuResourcePool.worker_limit, 2);
        assert.equal(resident.cpuResourcePool.queue_capacity, 8);
        assert.equal(resident.cpuResourcePool.active, 0);
        assert.equal(resident.cpuResourcePool.queued, 0);
        assert(resident.adapter.includes('NVIDIA GeForce RTX 3060 Laptop GPU'));
        const timestamps = window.player.gpuFrameTimings;
        assert.equal(timestamps.status, 'MEASURED');
        assert.equal(timestamps.readback, 'AFTER_WINDOW_LOOP');
        assert.equal(timestamps.samples.length, 720);
        const cpuFrames = window.player.frameTimings
          .slice(120, 720)
          .map((r) => r.hostRenderMs);
        const gpuFrames = timestamps.samples
          .slice(120, 720)
          .map((r) => r.renderPassMs);
        assert.deepEqual(
          timestamps.samples.slice(120).map((r) => r.frame),
          Array.from({ length: 600 }, (_, n) => n + 121),
        );
        // The redraw handler already includes acquire/present. Adding the main GPU
        // pass is a conservative processing bound, not a compositor/cadence sample.
        const processingFrames = cpuFrames.map((cpu, n) => cpu + gpuFrames[n]!);
        const processingP95Ms = p95(processingFrames);
        raw('frame-processing-budget', {
          cpuFrames,
          gpuFrames,
          processingFrames,
          processingP95Ms,
          presentGapP95Ms: window.presentGapP95Ms,
          scope:
            'Redraw handler wall time plus same-frame main GPU pass; present submission gaps measured separately',
          presentationCadence: 'NOT_QUALIFIED',
          limitations: [
            'No stable 60 FPS claim',
            'GPU uploads/compute/driver/compositor not independently timed',
            'Ordinary fallback camera may clip geometry; 1024 submitted instances is not 1024 large visible meshes',
          ],
        });
        assert(
          processingP95Ms <= contract.budgets.frameElapsedP95Ms,
          `Frame processing P95 ${processingP95Ms}`,
        );
        return raw('reference-resource-qualification', {
          identity: 'r12-reference-space-resource-processing/1',
          status: 'PASSED',
          hardware,
          measurements,
          gpuFixture: gpuPath,
          windowReport: join(output, 'result.json'),
          processingP95Ms,
          cpuHandlerP95Ms: p95(cpuFrames),
          gpuMainPassP95Ms: p95(gpuFrames),
          presentGapP95Ms: window.presentGapP95Ms,
          inputP95Ms: window.inputP95Ms,
          scope:
            'Frozen spatial CPU/work, static resource correctness/residency, redraw processing and posted-input composed pixels only',
          presentationCadence: 'NOT_QUALIFIED',
          physicalInput: 'NOT_RUN',
          photonLatency: 'NOT_RUN',
          physicalDeviceUnplug: 'NOT_RUN',
          completeEngineQualification: 'NOT_RUN',
        });
      },
    },
    {
      id: 'P74-02-C3',
      run() {
        const regression = verifiedRustRegression();
        const preservation = retainedRustAssertions();
        assert.equal(preservation.proof.length, 677);
        assert.equal(preservation.retainedMacroAssertions, 4234);
        const originalNames = new Set(
          preservation.proof.map((item) => item.currentId.split('::').at(-2)),
        );
        const originalIgnored = regression.ignored.filter(
          (item: { name: string }) =>
            originalNames.has(item.name.split('::').at(-1)),
        );
        const addedIgnored = regression.ignored.filter(
          (item: { name: string }) =>
            !originalNames.has(item.name.split('::').at(-1)),
        );
        assert.equal(originalIgnored.length, 102);
        assert(
          regression.runs.every(
            (run: {
              exit: number;
              summaries: Array<{ failed: number; filtered: number }>;
            }) =>
              run.exit === 0 &&
              run.summaries.every(
                (summary) => summary.failed === 0 && summary.filtered === 0,
              ),
          ),
        );
        artifacts.push(
          regression.report,
          ...regression.runs.map((run: { log: string }) => run.log),
        );
        const explicitGpuLogs = Object.keys(
          receipt('P73-02').artifactHashes,
        ).filter((path) => /rust-\d+\.json$/u.test(path));
        const actualCases = explicitGpuLogs.map((path) => ({
          path,
          run: readJson<{ exit: number; stdout: string }>(path),
        }));
        assert(
          actualCases.some(
            (item) =>
              item.run.exit === 0 &&
              item.run.stdout.includes(
                'test r12_resource_tests::shared_catalog_hot_ticks_release_cycles_and_device_generations ... ok',
              ),
          ),
        );
        return raw('regression-and-scope', {
          regressionReport: regression.report,
          originalSourceProof: preservation,
          originalIgnoredUnaccepted: originalIgnored,
          addedIgnoredUnacceptedInGlobalRegression: addedIgnored,
          explicitGpuCases: actualCases.map((item) => ({
            path: item.path,
            exit: item.run.exit,
          })),
          architecture: validateFrameworkSources(),
          deferred: readJson('docs/testing/R10-ARCHITECTURE-DEFERRED.json'),
          scope:
            'Required R12 cases run without skips; original ignores remain unaccepted, explicit GPU receipts do not rewrite global regression identities',
        });
      },
    },
    {
      id: 'P74-02-C4',
      run() {
        const integration = receipt('P74-01');
        assert(integration.cases.every((c) => c.status === 'PASS'));
        assert.equal(
          hashFile(contract.sdk.declaration),
          contract.sdk.declarationSha256,
        );
        const run = spawnSync(
          'node',
          [
            'scripts/check-engine-functional-planning.ts',
            ...closingRevalidationArguments(plan, 'P74-02'),
          ],
          {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 30000,
            maxBuffer: 8 * 1024 * 1024,
          },
        );
        raw('current-board-consistency', {
          exit: run.status,
          stdout: run.stdout,
          stderr: run.stderr,
          selfEvidencePendingReplacement: round.status === 'PASSED',
        });
        assert.equal(run.status, 0, run.stdout + run.stderr);
        return raw('closure-ready', {
          identity: round.identity,
          completedCasesAfterThisGate: 24,
          ownerAccepted: false,
          layers: {
            engine: 'INCREMENTAL_TRANSFORMS_AND_SPATIAL_CANDIDATES',
            compiler: 'CATALOG_3_PLAYER_9_10',
            guestSdk:
              'EXISTING_CHECKED_REFERENCES_AND_QUERIES_NO_NEW_ASSET_API',
            studio: 'WORKER_AND_REAL_ELECTRON_IMAGE_IPC_WEBGL',
            player: 'ORDINARY_RELEASE_WINDOW_AND_GPU_RESOURCE_CACHE',
            humanAi: 'SHARED_REVIEW_APPROVAL_TRANSACTIONS_AND_LIVE_DIAGNOSTICS',
          },
          qualification: 'PER_CASE_SCOPE_ONLY',
          presentationCadence: 'NOT_QUALIFIED',
          next: 'P75-01 freeze R13 scene/persistence contract',
          scope:
            'Update canonical plan/checklist/roadmap only after this receipt passes; strict rendered board validation follows',
        });
      },
    },
  ],
  [
    'scripts/engine/check-p74-acceptance.ts',
    'scripts/check-engine-functional-planning.ts',
    'scripts/engine/check-resource-window.py',
    'scripts/engine/checked-evidence-digests.ts',
    'scripts/engine/planning-evidence-prefetch.ts',
    'scripts/engine/evidence-digest-worker.ts',
    'scripts/engine/space-resource-delivery-fixture.ts',
    'scripts/engine/space-resource-fixture.ts',
    'scripts/engine/reference-machine.ts',
    'scripts/engine/evidence.ts',
    'scripts/engine/rust-preservation.ts',
    'scripts/engine/closing-revalidation.ts',
    'scripts/engine/engine-receipt.ts',
    'docs/design/R12-SPACE-RESOURCE-CONTRACT.json',
    'docs/design/R10-RUST-ASSERTION-PRESERVATION.json',
    'docs/testing/R10-ARCHITECTURE-DEFERRED.json',
    contract.sdk.declaration,
    player,
    'target/release/game-runtime.exe',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    ...paths,
    ...rustInputs(),
    ...nativeRuntimeEvidenceSources(),
    ...fixture.files,
  ],
  () => artifacts,
);
