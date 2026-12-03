import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  mkdtempSync,
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { type ModelRecipe } from '../studio/model/model-types.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { withWorkspaceWriteLock } from '../studio/workspace/workspace-write-lock.ts';

const scratch = mkdtempSync(join(tmpdir(), 'forgepilot-p35-authoring-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
mkdirSync(join(scratch, 'projects'));
const project = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'test',
  name: 'Model authoring gate',
  preset: 'empty-3d',
  initializeGit: false,
});
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const mcpServer = process.argv.includes('--bundled')
  ? resolve('dist/electron/engine-mcp/server.js')
  : resolve('studio/server/engine-mcp-server.ts');
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath,
});
const service = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath,
  registry,
});
const path = 'models/desk.model.json',
  absolute = join(project.root, path);
const recipe: ModelRecipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:desk',
  name: 'Desk',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [{ id: 'parameter:width', value: 2 }],
  materials: [
    { id: 'material:wood', name: 'Wood', baseColor: [0.3, 0.2, 0.1, 1] },
  ],
  parts: [
    {
      id: 'part:top',
      name: 'Top',
      parentId: null,
      materialId: 'material:wood',
      geometry: {
        kind: 'box',
        size: [{ parameter: 'parameter:width' }, 0.1, 1],
      },
      transform: {
        translation: [0, 1, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const create = { path, expectedSourceHash: null, recipe };
let rejected = 0;
function rejects(code: string, action: () => unknown) {
  assert.throws(action, (e: unknown) =>
    e instanceof ModelDocumentError
      ? e.diagnostic.code === code
      : !!e && typeof e === 'object' && 'code' in e && e.code === code,
  );
  rejected++;
}
try {
  const preview = registry.execute('model.preview', {
    command: 'model.create',
    input: create,
  });
  assert.equal(preview.changed, false);
  assert.equal(existsSync(absolute), false);
  const proposed = await service.propose({
    summary: 'Create a model through the shared registry',
    operations: [{ command: 'model.create', input: create }],
  });
  assert.equal(proposed.files.length, 1);
  assert.equal(existsSync(absolute), false);
  rejects('CHANGESET_APPROVAL_REQUIRED', () => service.apply(proposed.id));
  service.approve(proposed.id);
  const applied = service.apply(proposed.id);
  assert.equal(applied.status, 'applied');
  const createdBytes = readFileSync(absolute, 'utf8');
  assert.equal(JSON.parse(createdBytes).modelId, recipe.modelId);
  rejects('MODEL_SOURCE_CONFLICT', () =>
    registry.execute('model.create', create),
  );
  const edit = {
    path,
    expectedSourceHash: modelSourceHash(createdBytes),
    operations: [
      { kind: 'parameter.set', parameterId: 'parameter:width', value: 3 },
    ],
  };
  registry.execute('model.preview', { command: 'model.edit', input: edit });
  assert.equal(readFileSync(absolute, 'utf8'), createdBytes);
  const human = registry.execute('model.edit', edit);
  const humanBytes = readFileSync(absolute, 'utf8');
  assert.equal(human.changed, true);
  assert.deepEqual(
    (human.data as { affectedPartIds: string[] }).affectedPartIds,
    ['part:top'],
  );
  assert.equal(JSON.parse(humanBytes).parameters[0].value, 3);
  rejects('MODEL_SOURCE_CONFLICT', () => registry.execute('model.edit', edit));
  registry.execute('history.undo');
  assert.equal(readFileSync(absolute, 'utf8'), createdBytes);
  const ai = await service.propose({
    summary: 'Same semantic edit through AI ChangeSet',
    operations: [{ command: 'model.edit', input: edit }],
  });
  assert.equal(ai.files[0].afterText, humanBytes);
  service.approve(ai.id);
  service.apply(ai.id);
  assert.equal(readFileSync(absolute, 'utf8'), humanBytes);
  const second = new StudioCommandRegistry({
    projectRoot: project.root,
    kernelCliPath,
  });
  const historyPath = join(
    project.root,
    '.aigame/local/workspace-history.json',
  );
  const countBefore = JSON.parse(readFileSync(historyPath, 'utf8')).entries
    .length;
  registry.execute('model.create', {
    path: 'models/history.model.json',
    expectedSourceHash: null,
    recipe: { ...recipe, modelId: 'model:history' },
  });
  const historyModel = readFileSync(
    join(project.root, 'models/history.model.json'),
    'utf8',
  );
  second.execute('model.edit', {
    path: 'models/history.model.json',
    expectedSourceHash: modelSourceHash(historyModel),
    operations: [{ kind: 'model.rename', name: 'History preserved' }],
  });
  assert.equal(
    JSON.parse(readFileSync(historyPath, 'utf8')).entries.length,
    countBefore + 2,
  );
  second.dispose();
  withWorkspaceWriteLock(project.root, () => {
    const moduleUrl = pathToFileURL(
      resolve('studio/workspace/studio-command-registry.ts'),
    ).href;
    const script = `import { StudioCommandRegistry } from ${JSON.stringify(moduleUrl)}; const r = new StudioCommandRegistry(JSON.parse(process.argv[1])); try { r.execute('history.undo'); console.log('UNEXPECTED_WRITE'); } catch (e) { console.log(e.code); } finally { r.dispose(); }`;
    const child = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        script,
        JSON.stringify({ projectRoot: project.root, kernelCliPath }),
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 10000 },
    );
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stdout.trim(), 'WORKSPACE_WRITE_BUSY');
  });
  const race = await service.propose({
    summary: 'Commit-boundary conflict',
    operations: [
      {
        command: 'model.edit',
        input: {
          path,
          expectedSourceHash: modelSourceHash(humanBytes),
          operations: [{ kind: 'model.rename', name: 'Proposed rename' }],
        },
      },
    ],
  });
  service.approve(race.id);
  const originalApply = registry.applyApprovedFiles.bind(registry);
  registry.applyApprovedFiles = (
    ...args: Parameters<typeof registry.applyApprovedFiles>
  ) => {
    writeFileSync(absolute, `${humanBytes}\n`);
    return originalApply(...args);
  };
  const beforeRejectedCommit = registry.snapshot().history;
  rejects('CHANGESET_BASE_CHANGED', () => service.apply(race.id));
  assert.deepEqual(registry.snapshot().history, beforeRejectedCommit);
  assert.equal(readFileSync(absolute, 'utf8'), `${humanBytes}\n`);
  registry.applyApprovedFiles = originalApply;
  writeFileSync(absolute, humanBytes);
  service.rollback(ai.id);
  assert.equal(readFileSync(absolute, 'utf8'), createdBytes);
  const failing = {
    ...edit,
    operations: [
      { kind: 'parameter.set', parameterId: 'parameter:width', value: 4 },
      { kind: 'part.remove', partId: 'part:missing' },
    ],
  };
  rejects('MODEL_PART_MISSING', () => registry.execute('model.edit', failing));
  assert.equal(readFileSync(absolute, 'utf8'), createdBytes);
  rejects('MODEL_PARAMETER_MISSING', () =>
    registry.execute('model.edit', {
      ...edit,
      operations: [
        { kind: 'parameter.remove', parameterId: 'parameter:width' },
      ],
    }),
  );
  assert.equal(readFileSync(absolute, 'utf8'), createdBytes);
  rejects('MODEL_COMMAND_ARGUMENT', () =>
    registry.execute('model.edit', {
      ...edit,
      operations: [
        {
          kind: 'part.update',
          partId: 'part:top',
          patch: { rendererHandle: 5 },
        },
      ],
    }),
  );
  rejects('MODEL_PATH_UNSAFE', () =>
    registry.execute('model.query', { path: 'models/../escape.model.json' }),
  );
  mkdirSync(join(scratch, 'outside'));
  symlinkSync(
    join(scratch, 'outside'),
    join(project.root, 'models', 'linked'),
    'junction',
  );
  rejects('MODEL_PATH_UNSAFE', () =>
    registry.execute('model.create', {
      ...create,
      path: 'models/linked/escape.model.json',
    }),
  );
  assert.equal(
    existsSync(join(scratch, 'outside', 'escape.model.json')),
    false,
  );
  registry.execute('model.edit', edit);
  writeFileSync(absolute, `${humanBytes}\n`);
  rejects('MODEL_SOURCE_CONFLICT', () => registry.execute('history.undo'));
  assert.equal(readFileSync(absolute, 'utf8'), `${humanBytes}\n`);
  writeFileSync(absolute, humanBytes);
  const reopened = new StudioCommandRegistry({
    projectRoot: project.root,
    kernelCliPath,
  });
  reopened.execute('history.undo');
  assert.equal(readFileSync(absolute, 'utf8'), createdBytes);
  reopened.execute('history.redo');
  assert.equal(readFileSync(absolute, 'utf8'), humanBytes);
  reopened.dispose();
  const requests = [
    {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'model.build.start',
        arguments: {
          path,
          expectedSourceHash: modelSourceHash(humanBytes),
          idempotencyKey: 'mcp-model-build',
        },
      },
    },
    { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'model.describe', arguments: {} },
    },
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'model.query', arguments: { path } },
    },
    {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'model.preview',
        arguments: { command: 'model.edit', input: edit },
      },
    },
  ];
  const mcp = spawnSync(
    process.execPath,
    [mcpServer, '--project', project.root],
    {
      encoding: 'utf8',
      windowsHide: true,
      input: `${requests.map((request) => JSON.stringify(request)).join('\n')}\n`,
      timeout: 20000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, AIGAME_STUDIO_KERNEL_CLI: kernelCliPath },
    },
  );
  assert.equal(mcp.status, 0, mcp.stderr);
  const responses = new Map(
    mcp.stdout
      .trim()
      .split('\n')
      .map((line) => {
        const message = JSON.parse(line);
        return [message.id, message.result];
      }),
  );
  assert.ok(
    responses
      .get(1)
      .tools.some((tool: { name: string }) => tool.name === 'model.preview'),
  );
  assert.deepEqual(
    responses.get(2).structuredContent.recipeSchema.properties.schemaVersion
      .enum,
    ['1.0.0', '1.1.0'],
  );
  const discovery = responses.get(2).structuredContent;
  assert.deepEqual(
    discovery.operationSchema.items.oneOf.map(
      (item: { properties: { kind: { const: string } } }) =>
        item.properties.kind.const,
    ),
    discovery.operations,
  );
  const updateSchema = discovery.operationSchema.items.oneOf.find(
    (item: { properties: { kind: { const: string } } }) =>
      item.properties.kind.const === 'part.update',
  );
  assert.deepEqual(updateSchema.required, ['kind', 'partId', 'patch']);
  assert.equal(updateSchema.additionalProperties, false);
  assert.equal(updateSchema.properties.patch.additionalProperties, false);
  assert(!Object.hasOwn(updateSchema.properties.patch.properties, 'id'));
  assert.equal(discovery.operationSchema.maxItems, 256);
  assert(discovery.operationSchema.$defs.part);
  assert(discovery.commands.includes('model.build.start'));
  assert(discovery.commands.includes('model.observe'));
  assert(!discovery.publication.subset.includes('pending'));
  assert.equal(
    responses.get(3).structuredContent.sourceHash,
    modelSourceHash(humanBytes),
  );
  assert.equal(responses.get(4).isError, true);
  assert.equal(
    responses.get(4).structuredContent.code,
    'MODEL_SOURCE_CONFLICT',
  );
  assert.equal(
    responses.get(4).structuredContent.details.path,
    '/expectedSourceHash',
  );
  assert.equal(readFileSync(absolute, 'utf8'), humanBytes);
  const buildId = responses.get(5).structuredContent.id;
  assert.match(buildId, /^model-job:[a-f0-9]{64}$/u);
  const resultRequest = {
    jsonrpc: '2.0',
    id: 6,
    method: 'tools/call',
    params: { name: 'model.build.result', arguments: { id: buildId } },
  };
  const resumedMcp = spawnSync(
    process.execPath,
    [mcpServer, '--project', project.root],
    {
      encoding: 'utf8',
      windowsHide: true,
      input: `${JSON.stringify(resultRequest)}\n`,
      timeout: 20000,
      env: { ...process.env, AIGAME_STUDIO_KERNEL_CLI: kernelCliPath },
    },
  );
  assert.equal(resumedMcp.status, 0, resumedMcp.stderr);
  const built = JSON.parse(resumedMcp.stdout.trim()).result;
  assert.equal(built.isError, false);
  assert.equal(built.structuredContent.sourceHash, modelSourceHash(humanBytes));
  assert.equal(built.structuredContent.triangleCount, 12);
  assert.equal(built.structuredContent.published, false);
  assert.equal('geometry' in built.structuredContent, false);
  assert.ok(
    readFileSync(join(project.root, '.aigame/audit.jsonl'), 'utf8').includes(
      'changeset.rollback',
    ),
  );
  const pendingPath = join(
    project.root,
    '.aigame/local/pending-workspace-transaction.json',
  );
  const recoveryEntry = {
    id: 'recovery-test',
    label: 'Interrupted edit',
    createdAt: new Date().toISOString(),
    before: [{ path, content: humanBytes }],
    after: [{ path, content: `${humanBytes}\n` }],
  };
  const reopen = () =>
    new StudioCommandRegistry({ projectRoot: project.root, kernelCliPath });
  for (const phase of ['prepared', 'applied']) {
    writeFileSync(
      pendingPath,
      JSON.stringify({ schemaVersion: '1.0.0', phase, entry: recoveryEntry }),
    );
    writeFileSync(absolute, `${humanBytes}\n\n`);
    rejects('WORKSPACE_RECOVERY_CONFLICT', reopen);
    assert.equal(readFileSync(absolute, 'utf8'), `${humanBytes}\n\n`);
    assert.equal(existsSync(pendingPath), true);
    writeFileSync(absolute, `${humanBytes}\n`);
    const recovered = reopen();
    recovered.dispose();
    assert.equal(existsSync(pendingPath), false);
    assert.equal(
      readFileSync(absolute, 'utf8'),
      phase === 'prepared' ? humanBytes : `${humanBytes}\n`,
    );
  }
  console.log(
    JSON.stringify({
      gate: 'P35 shared model authoring',
      previewReadOnly: true,
      humanAiByteParity: true,
      staleHashRejected: true,
      exactRollback: true,
      reopenUndoRedo: true,
      batchAtomic: true,
      pathEscapeRejected: true,
      negativeCases: rejected,
      mcpDiscoveryAndDiagnostics: true,
      mcpBuildAndReopenResult: true,
      bundledMcp: process.argv.includes('--bundled'),
      multipleRegistriesPreserveHistory: true,
      competingProcessRejected: true,
      approvalHashCheckedAtCommit: true,
      recoveryPreservesExternalEdits: true,
      idempotentJobsValidated: false,
      result: 'passed',
    }),
  );
} finally {
  registry.dispose();
  // Retain this bounded temporary fixture for failure inspection; no user project is touched.
}
