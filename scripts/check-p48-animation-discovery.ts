import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';
const evidence = mkdtempSync(resolve('artifacts/p48-animation-discovery-'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: evidence,
  directoryName: 'project',
  name: 'Discovery parity',
  preset: 'empty-3d',
  initializeGit: false,
});
const before = readFileSync(join(project.root, 'assets/asset-manifest.json'));
const rpc = spawnSync(
  process.execPath,
  [resolve('studio/server/engine-mcp-server.ts'), '--project', project.root],
  {
    windowsHide: true,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout: 30000,
    env: {
      ...process.env,
      AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'),
    },
    input:
      [
        { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'animation.describe', arguments: {} },
        },
      ]
        .map((v) => JSON.stringify(v))
        .join('\n') + '\n',
  },
);
assert.equal(rpc.status, 0, rpc.stderr);
const replies = rpc.stdout
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
const listed = replies.find((r) => r.id === 1),
  described = replies.find((r) => r.id === 2);
assert(
  !listed.error && !described.error && !described.result.isError,
  JSON.stringify(described),
);
const data = described.result.structuredContent;
assert.deepEqual(
  data,
  JSON.parse(
    JSON.stringify(
      animationQueries.execute(
        'animation.describe',
        {},
        {
          read: () => {
            throw Error('Read-only discovery accessed project source');
          },
        },
      ),
    ),
  ),
);
for (const name of [
  'animation.import.inspect',
  'animation.import.query',
  'animation.import.preview_reimport',
  'scene.mesh.animation',
  'scene.animation.control',
]) {
  const tool = listed.result.tools.find(
    (tool: { name: string }) => tool.name === name,
  );
  assert(tool, name);
  assert.deepEqual(data.commands[name], tool.inputSchema, name);
}
for (const name of ['animation.import.create', 'animation.import.reimport']) {
  assert(data.invocation.changeSetOperations.includes(name));
  assert(
    !listed.result.tools.some((tool: { name: string }) => tool.name === name),
  );
}
assert(
  data.capability.supported.includes(
    'studio-webgl2-and-native-player-gpu-skinning',
  ),
);
assert(!data.capability.unavailable.includes('gpu-skinning'));
assert(data.capability.unavailable.includes('morph-target-animation'));
const ajv = new Ajv2020();
const inspect = ajv.compile(data.commands['animation.import.inspect']),
  create = ajv.compile(data.commands['animation.import.create']);
const input = {
  sourcePath: 'source.glb',
  importId: 'import:test',
  animationId: 'animation:test',
  modelId: 'model:test',
  resourceId: 'mesh:test',
  name: 'Test',
  ticksPerSecond: 60,
  missingNormals: 'reject',
};
const withHash = { ...input, expectedSourceHash: 'a'.repeat(64) };
assert(inspect(input));
assert(!create(input));
assert(create(withHash));
const control = ajv.compile(data.commands['scene.animation.control']);
assert(
  control({
    scene: 'scenes/main.game.json',
    objectId: 'object:test',
    componentId: 'component:test',
    tick: 0,
    control: { kind: 'pause' },
  }),
);
assert(!control({ tick: 0, control: { kind: 'pause' } }));
assert(
  !control({
    scene: 'scenes/main.game.json',
    objectId: 'object:test',
    componentId: 'component:test',
    tick: 0,
    control: { kind: 'pause', unknown: true },
  }),
);
const bind = ajv.compile(data.commands['scene.mesh.animation']);
const bindingInput = {
  scene: 'scenes/main.game.json',
  objectId: 'object:test',
  componentId: 'component:test',
  animation: {
    schemaVersion: '1.0.0',
    descriptorPath: `models/imports/animation-${'a'.repeat(32)}/animation.import.json`,
    sourcePath: 'animations/test.animation.json',
    skinId: 'skin:test',
    state: {
      schemaVersion: '1.0.0',
      instanceId: 'animation-instance:test',
      animationId: 'animation:test',
      clipId: 'clip:test',
      simulationTicksPerSecond: 60,
      anchorTick: 0,
      positionTick: 0,
      speed: { numerator: 1, denominator: 1 },
      playing: true,
      loop: true,
    },
  },
};
assert(bind(bindingInput), JSON.stringify(bind.errors));
assert(
  !bind({
    ...bindingInput,
    animation: { ...bindingInput.animation, state: {} },
  }),
);
assert.deepEqual(
  readFileSync(join(project.root, 'assets/asset-manifest.json')),
  before,
);
writeFileSync(join(evidence, 'discovery.json'), JSON.stringify(data, null, 2));
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      scope:
        'real stdio tools/list and animation.describe parity, source-free discovery, inspect/create hash distinction, scene required fields and unchanged manifest',
    },
    null,
    2,
  ),
);
console.log(
  `PASS animation capability discovery and MCP schema parity: ${evidence}`,
);
