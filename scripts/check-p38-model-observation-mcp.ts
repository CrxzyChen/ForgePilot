import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { callImportMcp as callRawImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { CompletionRunService } from '../studio/workspace/completion-run-service.ts';
import { listModelObservations } from '../studio/model/model-observation-jobs.ts';

const bundled = process.argv.includes('--bundled');
const mcpEntry = resolve(
  bundled
    ? 'dist/electron/engine-mcp/server.js'
    : 'studio/server/engine-mcp-server.ts',
);
function callImportMcp<T>(
  projectRoot: string,
  name: string,
  input: Record<string, unknown>,
  options: Parameters<typeof callRawImportMcp>[3] = {},
): T {
  return callRawImportMcp<T>(projectRoot, name, input, { ...options, bundled });
}

const scratch = mkdtempSync(join(tmpdir(), 'p38-observation-mcp-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
mkdirSync(join(scratch, 'projects'));
const { root } = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'observation',
  name: 'Model observation gate',
  preset: 'empty-3d',
  initializeGit: false,
});
for (const skill of ['author-static-model', 'edit-imported-model']) {
  const relativePath = `.agents/skills/${skill}/SKILL.md`;
  assert.equal(
    readFileSync(join(root, relativePath), 'utf8'),
    readFileSync(resolve('templates/3d/files', relativePath), 'utf8'),
  );
  assert(readFileSync(join(root, 'AGENTS.md'), 'utf8').includes(relativePath));
}
mkdirSync(join(root, 'models'), { recursive: true });
const path = 'models/observation.model.json';
const recipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:observation',
  name: 'Observation',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [{ id: 'material:red', name: 'Red', baseColor: [1, 0, 0, 1] }],
  parts: [
    {
      id: 'part:body',
      name: 'Body',
      parentId: null,
      materialId: 'material:red',
      geometry: { kind: 'box', size: [3, 2, 1] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const manifestBefore = readFileSync(join(root, 'assets/asset-manifest.json'));
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
const applyViaMcp = (command: string, input: Record<string, unknown>) => {
  const proposed = callImportMcp<{ id: string; status: string }>(
    root,
    'change.propose',
    { summary: command, operations: [{ command, input }] },
  );
  assert.equal(proposed.status, 'awaitingApproval');
  assert.throws(
    () => callImportMcp(root, 'change.apply', { id: proposed.id }),
    /approv/i,
  );
  changes.approve(proposed.id); // Test-controller approval, not agent self-approval.
  assert.equal(
    callImportMcp<{ status: string }>(root, 'change.apply', { id: proposed.id })
      .status,
    'applied',
  );
};
const create = { path, expectedSourceHash: null, recipe };
callImportMcp(root, 'model.preview', {
  command: 'model.create',
  input: create,
});
applyViaMcp('model.create', create);
const queried = callImportMcp<{ source: string; sourceHash: string }>(
  root,
  'model.query',
  { path },
);
const source = queried.source;
const referenceContext = callImportMcp<{
  complete: boolean;
  sourceHash: string;
  resourceIds: string[];
}>(root, 'model.context.references', {
  path,
  expectedSourceHash: queried.sourceHash,
});
assert.equal(referenceContext.complete, true);
assert.equal(referenceContext.sourceHash, queried.sourceHash);
assert.deepEqual(referenceContext.resourceIds, []);
const args = { path, expectedSourceHash: queried.sourceHash };
assert.equal(
  createHash('sha256').update(source).digest('hex'),
  args.expectedSourceHash,
);
const stages: string[] = [];
const shared = await registry.executeAsync('model.observe', args, {
  onObservationProgress: (message) => stages.push(message),
});
assert.equal(shared.changed, false);
const expected = shared.data as {
  images: Array<{ data: string; sha256: string }>;
};
assert.equal(expected.images.length, 3);
await assert.rejects(
  registry.executeAsync('model.observe', args, { signal: AbortSignal.abort() }),
);
const rpc = spawnSync(process.execPath, [mcpEntry, '--project', root], {
  windowsHide: true,
  encoding: 'utf8',
  timeout: 45000,
  maxBuffer: 8 * 1024 * 1024,
  env: {
    ...process.env,
    AIGAME_STUDIO_ASSET_BROKER_URL: '',
    AIGAME_STUDIO_ASSET_BROKER_TOKEN: '',
    AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'),
    AIGAME_STUDIO_GAME_RUNTIME: resolve('target/debug/ai-game-player.exe'),
    AIGAME_STUDIO_WORLD_RUNTIME: resolve('target/debug/game-runtime.exe'),
  },
  input:
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'model.observe',
        arguments: args,
        _meta: { progressToken: 'model-observation-test' },
      },
    }) + '\n',
});
assert.equal(rpc.status, 0, rpc.stderr || String(rpc.error));
const events = rpc.stdout
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
const notifications = events.filter(
  (event) => event.method === 'notifications/progress',
);
assert.equal(notifications.length, 6);
assert.deepEqual(
  notifications.map((event) => event.params.progress),
  [1, 2, 3, 4, 5, 6],
);
assert(
  notifications.every(
    (event) =>
      event.params.progressToken === 'model-observation-test' &&
      event.params.total === 6,
  ),
);
assert.deepEqual(
  notifications.map((event) => event.params.message),
  stages,
);
assert.equal(
  events.at(-1).id,
  1,
  'Progress must precede the final tool response.',
);
const reply = rpc.stdout
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line))
  .find((value) => value.id === 1);
assert(reply && !reply.error && !reply.result.isError, JSON.stringify(reply));
const images = reply.result.content.filter(
  (block: { type: string }) => block.type === 'image',
);
assert.equal(images.length, 3);
for (let index = 0; index < images.length; index++) {
  assert.equal(images[index].mimeType, 'image/png');
  assert.equal(images[index].data, expected.images[index]!.data);
  assert.equal(
    createHash('sha256')
      .update(Buffer.from(images[index].data, 'base64'))
      .digest('hex'),
    reply.result.structuredContent.images[index].sha256,
  );
  assert.equal(
    reply.result.structuredContent.images[index].sourceHash,
    args.expectedSourceHash,
  );
  assert.equal(reply.result.structuredContent.images[index].data, undefined);
  assert.equal(
    reply.result.structuredContent.images[index].quality.sourceHash,
    args.expectedSourceHash,
  );
  assert.equal(
    reply.result.structuredContent.images[index].quality.triangleCount,
    12,
  );
  assert.equal(
    reply.result.structuredContent.images[index].quality.parts[0].partId,
    'part:body',
  );
}
assert.equal(readFileSync(join(root, path), 'utf8'), source);
const cancelled = spawnSync(process.execPath, [mcpEntry, '--project', root], {
  windowsHide: true,
  encoding: 'utf8',
  timeout: 45000,
  maxBuffer: 8 * 1024 * 1024,
  env: {
    ...process.env,
    AIGAME_STUDIO_ASSET_BROKER_URL: '',
    AIGAME_STUDIO_ASSET_BROKER_TOKEN: '',
    AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'),
    AIGAME_STUDIO_GAME_RUNTIME: resolve('target/debug/ai-game-player.exe'),
    AIGAME_STUDIO_WORLD_RUNTIME: resolve('target/debug/game-runtime.exe'),
  },
  input:
    [
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'model.observe', arguments: args },
      },
      {
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { requestId: 'unknown' },
      },
      {
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { requestId: {} },
      },
      {
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { requestId: 2 },
      },
      { jsonrpc: '2.0', id: 3, method: 'ping' },
    ]
      .map((request) => JSON.stringify(request))
      .join('\n') + '\n',
});
assert.equal(cancelled.status, 0, cancelled.stderr || String(cancelled.error));
const cancelledReplies = cancelled.stdout
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
assert.equal(
  cancelledReplies.find((value) => value.id === 2),
  undefined,
  'Cancelled observation must not return images or a success response.',
);
assert.deepEqual(
  cancelledReplies.find((value) => value.id === 3)?.result,
  {},
  'Cancellation leaves the MCP connection responsive.',
);
assert.deepEqual(
  readFileSync(join(root, 'assets/asset-manifest.json')),
  manifestBefore,
);
const edit = {
  path,
  expectedSourceHash: args.expectedSourceHash,
  operations: [
    {
      kind: 'part.update',
      partId: 'part:body',
      patch: { geometry: { kind: 'box', size: [1, 2, 3] } },
    },
  ],
};
callImportMcp(root, 'model.preview', { command: 'model.edit', input: edit });
assert.equal(
  readFileSync(join(root, path), 'utf8'),
  source,
  'Preview must not apply the edit.',
);
applyViaMcp('model.edit', edit);
const edited = callImportMcp<{ sourceHash: string }>(root, 'model.query', {
  path,
});
assert.notEqual(edited.sourceHash, args.expectedSourceHash);
const validated = callImportMcp<{ valid: boolean; triangles: number }>(
  root,
  'model.validate',
  { path },
);
assert.equal(validated.valid, true);
assert.equal(validated.triangles, 12);
const buildInput = {
  path,
  expectedSourceHash: edited.sourceHash,
  idempotencyKey: 'observation-edited-build',
};
const build = callImportMcp<{ id: string }>(
  root,
  'model.build.start',
  buildInput,
);
const buildStatus = callImportMcp<{ status: string }>(
  root,
  'model.build.status',
  { id: build.id },
);
assert.equal(buildStatus.status, 'succeeded');
assert.equal(
  callImportMcp<{ id: string }>(root, 'model.build.start', buildInput).id,
  build.id,
);
const artifact = callImportMcp<{
  sourceHash: string;
  triangleCount: number;
  published: boolean;
}>(root, 'model.build.result', { id: build.id });
assert.equal(artifact.sourceHash, edited.sourceHash);
assert.equal(artifact.triangleCount, 12);
assert.equal(artifact.published, false);
const observedEdit = callImportMcp<{
  images: { sha256: string; quality: { parts: { sizeMeters: number[] }[] } }[];
}>(root, 'model.observe', { path, expectedSourceHash: edited.sourceHash });
assert.deepEqual(
  observedEdit.images[0]!.quality.parts[0]!.sizeMeters,
  [1, 2, 3],
);
assert.notEqual(observedEdit.images[0]!.sha256, expected.images[0]!.sha256);
assert.throws(
  () => callImportMcp(root, 'model.observe', args),
  /changed|CONFLICT/i,
);
const runs = new CompletionRunService({ projectRoot: root });
const goal = runs.syncGoal({
  threadId: 'observation-mcp-retry',
  objective: 'Observe revised model',
  status: 'active',
  createdAt: 1_788_540_000,
  updatedAt: 1_788_540_001,
  authority: {
    providerApprovalMode: 'per-call',
    candidateSelectionMode: 'human-required',
    changeSetApprovalMode: 'human-required',
    budgetCurrency: 'CNY',
    budgetLimit: 0,
  },
  plan: [{ step: 'Observe model', status: 'inProgress' }],
});
const failure = callImportMcp<{
  code: string;
  details: { observationId: string; attempt: number };
}>(root, 'model.observe', args, { expectError: true });
assert.match(failure.details.observationId, /^model-observation:/);
assert.equal(failure.details.attempt, 1);
assert.equal(
  callImportMcp<{ status: string }>(root, 'completion.run_current', {}).status,
  'waiting',
);
const retriedObservation = callImportMcp<{
  observationId: string;
  images: { sha256: string }[];
}>(root, 'model.observe', {
  path,
  expectedSourceHash: edited.sourceHash,
  retryObservationId: failure.details.observationId,
});
assert.equal(retriedObservation.observationId, failure.details.observationId);
assert.equal(retriedObservation.images.length, 3);
assert.deepEqual(
  retriedObservation.images.map((image) => image.sha256),
  observedEdit.images.map((image) => image.sha256),
);
const recoveredRun = callImportMcp<{ runId: string; status: string }>(
  root,
  'completion.run_current',
  {},
);
assert.equal(recoveredRun.runId, goal.runId);
assert.equal(recoveredRun.status, 'running');
const task = listModelObservations(root).find(
  (job) => job.id === failure.details.observationId,
)!;
assert.equal(task.attempt, 2);
assert.equal(task.status, 'succeeded');
assert.equal(task.history?.[0]?.status, 'failed');
assert.equal(task.history?.[0]?.sourceHash, args.expectedSourceHash);
assert.equal(task.completion.planStepId, goal.activePlanStepId);
writeFileSync(
  join(scratch, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      sharedCommandMatchesMcpImages: true,
      sourcePreserved: true,
      manifestPreserved: true,
      mcpCreateEditObserve: true,
      goalOwnedFailureRetryWithFreshImages: true,
      bundled,
      independentCopilotAuthorship: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ result: 'passed', scratch }));
