import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { gameSdkLimits, gameSdkOperations } from '../../sdk/game-sdk/description.ts';
import { GAME_SDK } from '../../studio/compiler/game-sdk-contract.ts';
import { readInstalledSdkContract } from '../../studio/capabilities/installed-sdk-contract.ts';
import { hashFile } from './evidence.ts';

const path = 'docs/design/R17-AUTHORING-CONTRACT-v1.json';
assert(!existsSync(path), 'Do not replace an already frozen contract');
const proposalPath = 'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json';
const proposal = JSON.parse(readFileSync(proposalPath, 'utf8'));
assert.equal(proposal.status, 'APPROVED_INDEPENDENT_CONSTRUCTION_ONLY');
assert.equal(hashFile(proposal.ownerApproval.receipt), proposal.ownerApproval.receiptSha256);
const plan = JSON.parse(readFileSync('docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'utf8'));
const round = plan.rounds.find((r: { code: string }) => r.code === 'R17');
assert.deepEqual(round.dependsOn, ['R16']);
assert.equal(round.fixedCaseCount, 24);
const shared = {
  internal: { state: 'SOURCE_IR_CONTROL_PLANE', owner: 'studio/workspace/scene-authoring-service.ts' },
  compiler: { state: 'REQUIRES_CURRENT_BASELINE', owner: 'studio/compiler/native-project-loader.ts' },
  guest: { state: 'SOURCE_WRITES_UNAVAILABLE_BY_DESIGN', owner: 'sdk/game-sdk/game-sdk.d.ts', access: 'Only selected callback-scoped GameContext operations; no authoring, filesystem or native handles.' },
  Studio: { state: 'REQUIRES_CURRENT_BASELINE', owner: 'studio/workspace/studio-command-registry.ts' },
  Player: { state: 'REQUIRES_CURRENT_BASELINE', owner: 'studio/compiler/native-player-package.ts', access: 'Compiled runtime DTOs and admission; no live World storage or source authoring.' },
};
const features = [
  { id: 'scene-prefab-components', commands: ['scene.object.create', 'scene.object.update', 'prefab.create', 'prefab.instantiate', 'scene.component.update'], schemas: ['schemas/scene.schema.json', 'schemas/prefab.schema.json'] },
  { id: 'physics-navigation-authoring', commands: ['scene.component.update', 'project.file.write'], schemas: ['schemas/native-scene-physics-v2.schema.json', 'schemas/native-navigation-source.schema.json'], limitation: 'Navigation requires explicitly selected 3D physics. A 2D physics project must reject navigation selection; no 2D navigation or fallback is registered.' },
  { id: 'material-animation-authoring', commands: ['scene.component.update', 'scene.animation.control', 'project.file.write'], schemas: ['schemas/material-source.schema.json', 'schemas/animation-source.schema.json', 'schemas/native-animation-clock-source.schema.json', 'schemas/native-animation-clock-component.json'], limitation: 'The common fixture selects native-scene-animation/1 clocks in all presets; speed uses integer numerator/denominator. This does not establish 2D skeletal rendering or scene mesh animation bindings. Rendering selection, animation catalog version and resources are explicit; absent bindings stay unavailable. Editor registration does not establish host delivery.' },
  { id: 'ui-audio-authoring', commands: ['scene.component.update', 'project.file.write'], schemas: ['schemas/native-audio-source-v2.schema.json', 'schemas/native-audio-bus-component.json', 'schemas/native-ui-state-component.json'], limitation: 'Source/simulation state and actual presentation/device playback are separate. R16 second-output deferral and performance gaps remain unqualified.' },
  { id: 'permission-transaction-audit-recovery', commands: ['change.propose', 'change.apply', 'change.propose_rollback', 'change.read'], owners: ['studio/workspace/changesets/index.ts', 'studio/workspace/transactions/index.ts', 'studio/settings/development-policy-service.ts'], limitation: 'Authority comes from trusted host/user admission; project files and tool arguments do not mint grants. Source-owned file inverse does not restore solver, device or external I/O.' },
  { id: 'diagnostics-replay-independent-build', commands: ['diagnostics.list', 'runtime.read_trace', 'runtime.run_replay', 'runtime.export_input_log', 'build.windows', 'build.read_report'], owners: ['studio/workspace/runtime-control-service.ts', 'studio/workspace/runtime-observation-service.ts', 'studio/workspace/studio-game-build-service.ts'], limitation: 'Current source/SDK/project/tool/artifact revision binding and bounded raw evidence are required. A headless replay is not a window/device or performance qualification.' },
].map(feature => ({ ...feature, delivery: structuredClone(shared), implementationAdmission: 'NOT_RUN_REQUIRES_BASELINE' }));
const changes = [
  { slot: 1, domain: 'scene-prefab', commands: ['prefab.create'], parameters: { scene: 'scenes/main.game.json', objectId: 'fixture:root', name: 'Neutral', pathPattern: 'prefabs/neutral-cycle-{cycle}.prefab.json' } },
  { slot: 2, domain: 'component-transform', commands: ['scene.component.update'], parameters: { objectId: 'fixture:root', componentId: 'fixture:transform', field: 'position', scalarByCycle: [1, 2, 3] } },
  { slot: 3, domain: 'physics', commands: ['scene.component.update'], parameters: { objectId: 'fixture:body', componentId: 'fixture:rigidbody', field: 'velocity', scalarByCycle: [0.25, 0.5, 0.75] } },
  { slot: 4, domain: 'navigation-or-explicit-2d-alternative', commands: ['project.file.write', 'scene.component.update'], parameters: { '3dAndMixed': 'assets/navigation/neutral.nav.json: bounded agent speed 1,2,3', '2d': 'Navigation selection rejected and audited; positive shape-size change 10,12,14 under selected 2D contract.' } },
  { slot: 5, domain: 'material-or-2d-paint', commands: ['scene.component.update'], parameters: { '3dAndMixed': 'fixture:material color', '2d': 'fixture:shape color', colorByCycle: ['#336699', '#4d80b3', '#6699cc'] } },
  { slot: 6, domain: 'animation-clock', commands: ['scene.component.update'], parameters: { objectId: 'fixture:animation', componentId: 'fixture:clock', numeratorByCycle: [3, 4, 5], denominator: 4, selection: 'native-scene-animation/1', scope: 'Committed deterministic clock state; no skeletal-rendering claim.' } },
  { slot: 7, domain: 'ui', commands: ['scene.component.update'], parameters: { objectId: 'fixture:ui', componentId: 'fixture:ui-state', field: 'text', textByCycle: ['Neutral 1', 'Neutral 2', 'Neutral 3'] } },
  { slot: 8, domain: 'audio', commands: ['scene.component.update'], parameters: { objectId: 'fixture:audio', componentId: 'fixture:audio-bus', field: 'volume', volumeByCycle: [0.75, 0.5, 0.25] } },
];
const costs = [
  { operations: ['component.types', 'runtime.sdk.describe'], complexity: 'Selection/descriptor work and bounded detached return. Cold manifest/schema checks explicit, not per-Tick.', overBudgetOutcome: 'Bounded description/schema admission rejects; qualification threshold exceedance is FAIL, not silently truncated success.', lifetime: 'Return bound to exact source/selection revision, not a performance certificate.', invalidation: 'Project switch or selected manifest/source change.', sizeBytes: 1048576 },
  { operations: ['scene.*', 'prefab.*', 'project.file.write'], complexity: 'Affected source size and indexed/reference validation; scene mutations may traverse the authored scene. Full maintenance is explicit control-plane work.', overBudgetOutcome: 'Existing source budget/reference/schema errors reject before commit; missing caps remain NOT_IMPLEMENTED in baseline.', lifetime: 'Committed source files; runtime state remains derived until explicit recompile/restart.', invalidation: 'Content hash, source revision and project root, not mtime alone.', sizeBytes: 4194304 },
  { operations: ['change.propose', 'change.apply', 'change.propose_rollback'], complexity: 'Explicit workspace fingerprint O(files+bytes), affected file copies and candidate validation. No recurring world/solver work.', overBudgetOutcome: 'No approved commit when preflight or budget fails; audit actual code. Qualification threshold exceedance is FAIL.', lifetime: 'Exact proposalHash/baseFingerprint/host authority; stale revision or expired grants reject.', invalidation: 'Any protected source, selected operation, reviewed hash or host-grant revision change.', sizeBytes: 262144, errors: ['CHANGESET_BASE_CHANGED', 'CHANGESET_PROPOSAL_CHANGED', 'CHANGESET_APPROVAL_REQUIRED', 'CHANGESET_POLICY_EXPIRED', 'CHANGESET_APPROVAL_HASH_MISMATCH'] },
  { operations: ['runtime.read_trace', 'runtime.run_replay', 'runtime.export_input_log'], complexity: 'Requested bounded history/input count and selected returned fields. No consumer means no full-history generation.', overBudgetOutcome: 'Existing bounded trace/session/replay admission reports actual error; unsupported evidence stays unavailable.', lifetime: 'Exact execution revision/session/generation/tick; input seed and order remain authoritative.', invalidation: 'Execution revision or session changes; reject mismatched replay/save contracts.', sizeBytes: 1048576 },
  { operations: ['build.windows', 'build.read_report'], complexity: 'Explicit cold project compilation and immutable asset copy; separate from hot preview and Tick scheduling.', overBudgetOutcome: 'Deadline/compiler/resource failure yields unsuccessful addressed build report; no runnable publication claim.', lifetime: 'Artifact/source/compiler/SDK hashes and offline dependency closure.', invalidation: 'Any bound source/tool/resource change; missing evidence remains unavailable.', sizeBytes: 262144 },
];
const budget = {
  status: 'FROZEN_BEFORE_R17_BASELINE_NOT_CURRENT_ENFORCEMENT',
  scope: 'New neutral R17 control-plane fixture. These qualification thresholds are not runtime performance promises and do not alter earlier round budgets.',
  projectSourceBytes: 33554432, projectSourceFiles: 4096, operationsPerChangeSet: 16, touchedFilesPerChangeSet: 16,
  inputBytesPerSemanticOperation: 4194304, diffPreviewBytes: 262144, returnedDiagnosticBytes: 1048576,
  queuedAuthoringOperations: 16, simultaneousWriteTransactionsPerProject: 1,
  warmSemanticOperationP95Ms: 1000, coldProposalDeadlineMs: 60000, cancelToQuiescenceMs: 2000,
  coldProjectBuildDeadlineMs: 60000, controlProcessPeakRssBytes: 1073741824, postWarmControlRssGrowthBytes: 67108864,
  fullHistoryRowsWithoutConsumer: 0, repeatedSourceScanPerAuthoritativeTick: 0,
  unauthorizedOrRejectedSourceWrites: 0, rollbackOwnedFileByteDifferences: 0,
  fixedWarmOperations: 8, measuredOperationsPerPreset: 24, independentJourneyCycles: 3,
  sampler: 'Raw performance.now()/process.cpuUsage()/process.memoryUsage() and actual owner/process counters. Freeze fixture bytes before actors. No forced GC, delayed samples, observer-only path or favorable replay.',
  referenceHardware: 'Record actual CPU/OS/runtime versions for each control run. Full window/GPU/device qualification remains R16/R17 integration/R18 pending; it is not inferred from this host-only budget.',
};
const caseParameters = round.tasks.flatMap((task: { id: string; kind: string; cases: Array<{ id: string; scenario: string; expected: string }> }) => task.cases.map(c => ({
  ...c, task: task.id, kind: task.kind, fixture: round.fixture.id, presets: [...round.fixture.presets], changesPerPreset: 8, journeyCycles: 3, seed: 1701,
  contractPointers: ['/features', '/changes', '/costs', '/budget', '/permissions', '/failuresAndRecovery'], result: 'NOT_RUN',
})));
const compilerGraph = await build({ entryPoints: ['scripts/engine/check-r17-authoring-contract.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: 'artifacts/engine-functional/r17-contract-unused', metafile: true, logLevel: 'silent' });
const installed = readInstalledSdkContract();
const sources = [...new Set([
  process.argv[1]!, 'scripts/engine/check-r17-authoring-contract.ts', proposalPath, proposal.ownerApproval.receipt,
  'docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'docs/testing/ROUND-17-CRITERIA.md', 'docs/rounds/ROUND-17-STUDIO-AI-DELIVERY.md',
  'docs/architecture/0027-framework-owned-runtime-performance.md', 'docs/architecture/0028-single-game-sdk-and-engine-ownership.md',
  installed.path, ...Object.keys(compilerGraph.metafile!.inputs),
  ...features.flatMap(f => [...(f.schemas ?? []), ...(f.owners ?? []), ...Object.values(f.delivery).map(d => d.owner)]),
  ...readdirSync('templates', { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => resolve(e.parentPath, e.name)),
])].sort();
const contract = {
  identity: 'r17-authoring-contract/1', round: 'r17-studio-ai-delivery/1', status: 'FROZEN_BEFORE_CONTRACT_AND_BASELINE_ACTORS',
  constructionAuthority: proposal.ownerApproval, formalRoundDependency: ['R16'], formalAdmission: false, qualification: 'NOT_RUN',
  selectedSdk: GAME_SDK, installedSdkSha256: installed.sha256, supportedContentVersions: Array.from({ length: 9 }, (_, i) => `game-project/${i + 2}`),
  fixtureContentVersion: 'game-project/10', actualTemplateContentVersions: { '2d': 'game-project/6', '3d': 'game-project/7', mixed: 'game-project/8' },
  fixture: round.fixture, features, changes, costs, sdkOperations: gameSdkOperations, sdkLimits: gameSdkLimits, budget, caseParameters,
  permissions: { modes: ['read-only', 'manual', 'project-auto'], store: 'Host-owned user data outside project writes', directHuman: 'Actual owner action through registry and source transaction', AI: 'Proposal then exact reviewed hash under trusted Codex tool admission or current host grant', forbidden: ['project-minted grant', 'unknown permission mode', 'expired grant revision', 'unauthorized file write', 'GUI-only validation bypass'] },
  failuresAndRecovery: { sourceRollback: 'Exact inverse of only owned source files; intervening edits conflict and unrelated files survive.', solverRollback: 'NOT_ESTABLISHED_BY_SOURCE_ROLLBACK', externalIoRollback: 'NOT_SUPPORTED', runtimeFailure: 'Failed/quarantined sessions do not continue if authoritative continuation cannot be guaranteed.', missingEvidence: 'NOT_RUN or unavailable, never fabricated success', sourceSwitch: 'Cancel outstanding control work, expire revision/token results, preserve local project rules.' },
  unresolved: [{ id: 'r16-device-and-performance', state: 'UNQUALIFIED', blocks: ['R17 formal acceptance', 'scenarios depending on unresolved R16 device/performance behavior'], independentConstructionBlocked: false }],
  assertions: { preserveOriginalCaseIdentities: true, oldFailuresOrSkipsAccepted: false, staticMappingExecuted: false, headlessWindowDeviceSubstitution: false },
  sourceHashes: Object.fromEntries(sources.map(p => [p, hashFile(p)])),
};
mkdirSync('docs/design', { recursive: true });
writeFileSync(path, JSON.stringify(contract, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ contract: path, status: contract.status, sourceBindings: sources.length, cases: caseParameters.length, formalAdmission: false }));
