import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
const evidence = mkdtempSync(resolve('artifacts/p44-shadow-authoring-'));
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio-data'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'shadow',
  name: 'Shadow authoring',
  preset: 'empty-3d',
  initializeGit: false,
});
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath,
});
const scene = project.manifest.entry.scene;
registry.execute('scene.object.create', { scene, name: 'Key light' });
const inspect = () =>
  registry.execute('scene.inspect', { path: scene }).data as SceneDocument;
const objectId = inspect().objects.at(-1)!.id;
registry.execute('scene.component.add', {
  scene,
  objectId,
  type: 'render:directional-light',
});
const componentId = inspect()
  .objects.find((o) => o.id === objectId)!
  .components.find((c) => c.type === 'render:directional-light')!.id;
const shadow = {
  version: 1,
  center: [0, 1, 0],
  radius: 3,
  resolution: 1024,
  bias: 0.002,
};
const input = { scene, objectId, componentId, shadow };
const text = () => readFileSync(join(project.root, scene), 'utf8');
const before = text();
const changes = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath,
  registry,
});
const ambient = await changes.propose({
  summary: 'Disable ambient fill',
  operations: [
    {
      command: 'scene.light.ambient',
      input: { scene, objectId, componentId, ambientIntensity: 0 },
    },
  ],
});
assert.equal(text(), before);
assert.throws(() => changes.apply(ambient.id));
changes.approve(ambient.id);
changes.apply(ambient.id);
const readAmbient = () =>
  inspect()
    .objects.find((o) => o.id === objectId)!
    .components.find((c) => c.id === componentId)!.data.ambientIntensity;
assert.equal(readAmbient(), 0);
for (const value of [undefined, -1, 2, '0']) {
  const prior = text();
  assert.throws(() =>
    registry.execute('scene.light.ambient', {
      scene,
      objectId,
      componentId,
      ambientIntensity: value,
    }),
  );
  assert.equal(text(), prior);
}
registry.execute('scene.light.ambient', {
  scene,
  objectId,
  componentId,
  ambientIntensity: null,
});
assert.equal(readAmbient(), undefined);
registry.execute('history.undo');
assert.equal(readAmbient(), 0);
registry.execute('history.undo');
assert.equal(text(), before);
const proposal = await changes.propose({
  summary: 'Configure key-light shadows',
  operations: [{ command: 'scene.light.shadow', input }],
});
assert.equal(proposal.status, 'awaitingApproval');
assert.equal(text(), before);
assert.throws(() => changes.apply(proposal.id));
assert.equal(text(), before);
changes.approve(proposal.id);
changes.apply(proposal.id);
const read = () =>
  inspect()
    .objects.find((o) => o.id === objectId)!
    .components.find((c) => c.id === componentId)!.data.shadow;
assert.deepEqual(read(), shadow);
registry.execute('scene.light.shadow', { ...input, shadow: null });
assert.equal(read(), undefined);
registry.execute('history.undo');
assert.deepEqual(read(), shadow);
for (const bad of [
  undefined,
  { ...shadow, bias: -1 },
  { ...shadow, resolution: 8192 },
]) {
  const prior = text();
  assert.throws(() =>
    registry.execute('scene.light.shadow', { ...input, shadow: bad }),
  );
  assert.equal(text(), prior);
}
assert.throws(() =>
  registry.execute('scene.light.shadow', {
    ...input,
    componentId: 'component:missing',
  }),
);
assert(
  (registry.execute('audit.list').data as { events: unknown[] }).events.length >
    0,
);
const prior = text();
const rpc =
  [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'scene.light.shadow',
        arguments: { ...input, shadow: null },
      },
    },
  ]
    .map((v) => JSON.stringify(v))
    .join('\n') + '\n';
const processResult = spawnSync(
  process.execPath,
  [resolve('studio/server/engine-mcp-server.ts'), '--project', project.root],
  {
    input: rpc,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
    env: { ...process.env, AIGAME_STUDIO_KERNEL_CLI: kernelCliPath },
  },
);
assert.equal(processResult.status, 0, processResult.stderr);
const messages = processResult.stdout
  .trim()
  .split(/\r?\n/)
  .map((row) => JSON.parse(row));
assert(
  messages
    .find((row) => row.id === 2)
    .result.tools.some(
      (tool: { name: string }) => tool.name === 'scene.light.shadow',
    ),
);
assert(
  messages
    .find((row) => row.id === 2)
    .result.tools.some(
      (tool: { name: string }) => tool.name === 'scene.light.ambient',
    ),
);
assert.match(
  JSON.stringify(messages.find((row) => row.id === 3)),
  /awaitingApproval/,
);
assert.equal(text(), prior, 'MCP proposal wrote live scene');
console.log(
  JSON.stringify({
    result: 'passed',
    evidence,
    previewDoesNotWrite: true,
    approvalRequired: true,
    persisted: true,
    disableUndo: true,
    invalidAtomic: true,
  }),
);
