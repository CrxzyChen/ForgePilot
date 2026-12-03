import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gameSdkLimits, gameSdkOperations } from '../../sdk/game-sdk/description.ts';
import { GAME_SDK } from '../../studio/compiler/game-sdk-contract.ts';
import { referenceMachine } from './reference-machine.ts';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const ref = path => ({ path, sha256: hash(path) });
const target = 'docs/design/R18-COMBINED-CONTRACT-v1.json';
assert(!existsSync(target), 'Frozen contracts must be revised, not overwritten.');
const planPath = 'docs/design/ENGINE-FUNCTIONAL-PLAN.json', policyPath = 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json';
const round = read(planPath).rounds.find(round => round.code === 'R18');
const status = read('docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json');
assert.equal(hash(status.currentCombinedBaseline.path), status.currentCombinedBaseline.sha256);
const baseline = read(status.currentCombinedBaseline.path);
const features = [
  ['world-and-ordered-ticks', 'crates/engine-world/src/lib.rs', 'studio/compiler/native-project-loader.ts', 'All presets; semantic objects/components, deterministic input and seeded ordered ticks.'],
  ['guest-isolation', 'crates/engine-script-quickjs/src/lib.rs', 'studio/compiler/native-module-compiler.ts', 'One selected Game SDK; callback values are isolated, no renderer/solver/storage handles or source-file writes.'],
  ['spatial-and-motion', 'crates/engine-runtime/src/native_execution/spatial.rs', 'studio/compiler/native-render-source.ts', '2D/3D transform and index selection follows scene space; mixed selects explicit space.'],
  ['physics', 'crates/physics/src/lib.rs', 'studio/compiler/native-scene-physics.ts', '2D uses2D physics;3D/mixed use3D physics. Component parity does not establish solver rollback.'],
  ['navigation', 'crates/navigation/src/lib.rs', 'studio/compiler/native-navigation.ts', '3D/mixed only with explicit3D physics;2D navigation unavailable and must reject.'],
  ['animation', 'crates/engine-runtime/src/native_execution/animation_clock.rs', 'studio/compiler/native-animation.ts', '2D:32 native clocks drive4sprite parts each through ordinary SDK;3D/mixed:32controllers with4skin/material parts each. No2D skeletal/PBR/controller equivalence claimed.'],
  ['rendering', 'crates/player/src/main.rs', 'studio/compiler/native-render-source.ts', '2D sprite texture/tint;3D mesh/material/skin; mixed contains both. Window/GPU/physical-input qualification remainsNOT_RUN.'],
  ['ui', 'crates/ui/src/lib.rs', 'studio/compiler/native-ui-catalog.ts', 'Explicit native-ui-catalog/5 and bundled font; committed text/visibility state. Pixel/layout/input qualification remains separate.'],
  ['audio', 'crates/engine-runtime/src/native_execution/audio_control.rs', 'studio/compiler/native-audio-v2.ts', 'Explicit native-scene-audio/2; committed voice state is not audible output or endpoint qualification.'],
  ['source-authoring-and-delivery', 'studio/workspace/scene-authoring-service.ts', 'studio/compiler/native-player-package.ts', 'Game IR source is authoritative; human/AI use approval/audit/owned-source rollback. Player consumes compiled DTOs.']
].map(([id, internal, compiler, scope]) => ({ id, scope, delivery: {
  internal: { owner: internal, state: 'DECLARED_EXISTING_IMPLEMENTATION_NOT_CURRENT_FULL_ACCEPTANCE' },
  compiler: { owner: compiler, state: 'SELECTED_SOURCE_ADMISSION_REQUIRES_ACTUAL_VALIDATION' },
  guest: { owner: 'sdk/game-sdk/game-sdk.d.ts', state: id === 'source-authoring-and-delivery' ? 'SOURCE_WRITES_UNAVAILABLE' : 'SELECTED_SEMANTIC_API_OR_ENGINE_OWNED_NO_HANDLES' },
  Studio: { owner: 'studio/workspace/project-session-service.ts', state: 'HEADLESS_BASELINE_ONLY_WINDOW_JOURNEY_NOT_RUN' },
  Player: { owner: 'studio/compiler/native-player-package.ts', state: 'PORTABLE_COMPONENT_BASELINE_ONLY_WINDOW_QUALIFICATION_NOT_RUN' }
} }));
const metricIds = ['simulationP95Ms', 'simulationP99Ms', 'meanProcessCpuMsPerTick', 'frameProcessingP95Ms', 'gpuMainPassP95Ms', 'inputToComposedPixelP95Ms', 'coldReadyMaxMs', 'closeMaxMs', 'runtimePeakRssMiB', 'playerPeakRssMiB', 'studioViewportPeakRssMiB'];
const policy = read(policyPath);
const metrics = metricIds.map(name => {
  const metric = policy.metrics.find(metric => metric.id === 'R16.' + name); assert(metric);
  return { ...metric, id: 'R18.' + name, inheritedPolicyMetric: metric.id, scope: 'R18 full combined fixture; same named process ownership. Adopt before qualification, not a current performance claim.' };
});
const capacities = read('docs/design/R16-MEASUREMENT-CONTRACT.json').budgets;
const contract = {
  identity: 'r18-combined-contract/1', status: 'FROZEN_BEFORE_ORIGINAL_CONTRACT_CASES', round: round.identity,
  formalRoundDependency: ['R17'], formalAdmission: false, qualification: 'NOT_RUN',
  authorities: [planPath, policyPath, 'docs/architecture/0027-framework-owned-runtime-performance.md', 'docs/architecture/0028-single-game-sdk-and-engine-ownership.md'].map(ref),
  selectedSdk: GAME_SDK, installedSdk: ref('sdk/game-sdk/game-sdk.d.ts'), fixture: round.fixture,
  compositionProfiles: ['docs/testing/R18-COMBINED-BASELINE-v2.json', 'docs/testing/R18-COMBINED-BASELINE-v3.json'].map(ref),
  baseline: status.currentCombinedBaseline, nativeBuild: ref('artifacts/engine-functional/r17-current-native-build/prepared-lVEuxp/build.json'),
  seeds: Object.entries(baseline.native).map(([preset, row]) => ({ preset, observations: { path: row.path, sha256: row.sha256 }, counts: row.counts })),
  features, sdkOperations: gameSdkOperations, sdkLimits: gameSdkLimits,
  sdkLifetime: { owner: 'crates/engine-runtime/src/native_execution.rs', return: 'Detached values or documented callback-scoped semantic snapshots; operation.visibility is authoritative. No public ECS/renderer/solver handles.', invalidation: 'Execution/source/resource/session/device revision as applicable; stale results cannot publish after retirement.', budget: 'Per-operation bounds in cost plus sdkLimits; batch request/read, value depth/nodes/bytes, event/input and animation counts remain distinct.', overBudget: 'Reject using the selected operation structured SDK error; never silently truncate successful authority or skip committed ticks.', recovery: 'Guest intents commit only after successful callbacks. Failure isolation remains; component/owned-source restoration does not establish full solver or external-I/O rollback.' },
  budgets: { metrics, capacities: Object.fromEntries(['gpuPayloadMiB', 'glyphEntries', 'glyphPayloadMiB', 'imageDecodedMiB', 'pcmDecodedMiB', 'hostQueuedRequests', 'hostAudioQueuedOperations', 'decodeLanes', 'decodeQueuedUniqueClips', 'deviceOperationTimeoutMs'].map(key => [key, capacities[key]])), capacitySource: ref('docs/design/R16-MEASUREMENT-CONTRACT.json'), workload: { stableModuleRecompiles: 0, stableRepeatedDecodes: 0, stableStaticUploads: 0, fullHistoryWithoutConsumer: 0, sourceScansPerAuthoritativeTick: 0, rejectedSourceWrites: 0, ownedSourceRollbackDifferences: 0 }, enforcement: 'NOT_RUN_FULL_COMBINED_QUALIFICATION' },
  sampling: { warmupFrames: 600, measuredFrames: 3600, repetitions: 3, longRunMinutes: 60, resolution: [1280, 720], simulationHz: 60, seed: 1801, physicalInputP95Ms: 100, frameP95Ms: 16.7, referenceMachine: referenceMachine(), build: 'Current debug Cargo baseline is functional only. Lock release binary/compiler/SDK/source/resource hashes before reference qualification.', windows: 'Ordinary Studio and portable Player, sequential runs; verify actual client physical1280x720 and record DPI/logical dimensions. Physical input and GPU-composed frame IDs required; headless or screenshot timestamps alone insufficient.', statistics: 'Nearest rank P50/P95/P99/max and every raw sample, each repetition separate; no adaptive warmup, pooled classes, missing samples, forced GC or dropped authoritative ticks.', memory: 'Declare PID+birth process sets; coherent RSS/private commit samples and owned retirement, original peaks and independently calibrated bounded trend. Do not derive tolerance from qualification failures.' },
  failuresAndRecovery: { sourceRollback: 'Only transaction-owned file bytes; external conflicts refuse overwrite.', componentRollback: 'Only documented component/intent rollback; full solver state requires its real checkpoint/save contract.', externalIoRollback: 'NOT_SUPPORTED', failedSession: 'Cannot continue when authoritative state is not guaranteed; retire owner.', sourceSwitch: 'Invalidate old results, cancel outstanding work, preserve local rules.', missingEvidence: 'NOT_RUN or explicit failure; never fabricated success.' },
  contractCases: round.tasks[0].cases,
  originalCases: round.tasks.flatMap(task => task.cases.map(entry => ({ ...entry, task: task.id, kind: task.kind }))),
  executableSubset: { current: ['P90-01-C1', 'P90-01-C2', 'P90-01-C3', 'P90-01-C4'], actor: 'scripts/engine/check-r18-combined-contract.ts', newEngineFeaturesAuthorizedByThisContract: false, functionalBaseline: '144 ticks single and batch8, exact selected state; full scale immutable.', negativeSelections: ['unknown-manifest', 'unknown-renderer', 'unknown-animation', 'unknown-audio', 'unknown-physics', 'invalid-writable-shape', 'unknown-policy-mode'], presets: ['2d', '3d', 'mixed'] },
  unresolved: [
    { id: 'independent-memory-trend-calibration', blocks: ['P90-02-C4-complete-numeric-method', 'P91-02-numeric-qualification', 'P92-02'], state: 'NOT_RUN', action: 'Freeze independently justified active-load trend tolerance before separate qualification; originalR16/R17 responsibilities retained.' },
    { id: 'reference-window-observer-admission', blocks: ['P91-02-numeric-qualification', 'P92-02'], state: 'NOT_RUN', action: 'Lock release build, actual dimensions, observer disturbance and complete CPU/GPU/physical-input frame linkage before qualification. No administrative GPU recording while deferred.' },
    { id: 'formal-round-dependency', blocks: ['R18-formal-acceptance'], state: 'R17_UNACCEPTED', action: 'Independent construction does not waive R17 or R16 acceptance.' }
  ]
};
assert.equal(contract.originalCases.length, 24);
for (const feature of features) for (const value of Object.values(feature.delivery)) assert(existsSync(value.owner), value.owner);
contract.sourceHashes = Object.fromEntries([...new Set(features.flatMap(feature => Object.values(feature.delivery).map(value => value.owner)).concat(['sdk/game-sdk/description.ts', 'studio/capabilities/runtime-support.ts', 'studio/capabilities/game-sdk-description.ts', 'scripts/engine/prepare-r18-combined-contract.mjs']))].map(path => [path, hash(path)]));
writeFileSync(target, JSON.stringify(contract, null, 2) + '\n');
console.log(JSON.stringify({ contract: ref(target), features: features.length, sdkOperations: gameSdkOperations.length, originalCases: contract.originalCases.length, qualification: 'NOT_RUN' }));
