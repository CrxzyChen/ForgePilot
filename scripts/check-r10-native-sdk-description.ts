import { SDK_CONTRACT_TYPE_FIXTURE } from '../studio/capabilities/installed-sdk-type-fixture.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  symlinkSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'vite';
import ts from 'typescript';
import { describeRuntimeSdk, validateRuntimeSdkDescription } from '../studio/capabilities/game-sdk-description.ts';
import { gameSdkOperationNames } from '../sdk/game-sdk/description.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry, STUDIO_MUTATING_COMMANDS } from '../studio/workspace/studio-command-registry.ts';
const base = resolve('artifacts/r10-native-sdk-description-v2');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'SDK discovery',
  preset: 'empty-2d',
  initializeGit: false,
});
const path = join(project.root, 'scripts/runtime.json'),
  original = readFileSync(path, 'utf8');
const description = describeRuntimeSdk(project.root);
assert.equal(description.state, 'selection-checked');
assert.equal(description.qualification, 'NOT_EVALUATED');
assert.equal(description.evidence.status, 'NOT_BOUND');
const writeCost = description.operations.find(
  (op) => op.name === 'ctx.writeField',
)!.cost;
assert(
  writeCost.includes('Empty pointer replaces the whole value without copying'),
);
assert(writeCost.includes('non-empty pointer copies the affected component'));
assert(writeCost.includes('whole candidate Schema validation'));
const batchCost = description.operations.find(
  (op) => op.name === 'ctx.writeBatch',
)!.cost;
assert(batchCost.includes('initial empty-pointer replacement avoids copying'));
assert(batchCost.includes('initial field write copies it once'));
assert(batchCost.includes('256 requests AND 65536 request-charge bytes'));
assert(!STUDIO_MUTATING_COMMANDS.has('runtime.sdk.describe'));
const signatures: string[] = [];
const sdkFile = 'sdk/game-sdk/game-sdk.d.ts';
const ast = ts.createSourceFile(
  sdkFile,
  readFileSync(sdkFile, 'utf8'),
  ts.ScriptTarget.Latest,
  true,
);
function visit(node: ts.Node) {
  if (
    ts.isInterfaceDeclaration(node) &&
    ['GameContext', 'ComponentView'].includes(node.name.text)
  )
    for (const member of node.members)
      if (
        (ts.isMethodSignature(member) || ts.isPropertySignature(member)) &&
        member.name &&
        ts.isIdentifier(member.name)
      )
        signatures.push(
          `${node.name.text === 'GameContext' ? 'ctx' : 'view'}.${member.name.text}`,
        );
  if (
    ts.isFunctionDeclaration(node) &&
    node.name &&
    ['defineSystem', 'defineBehavior'].includes(node.name.text)
  )
    signatures.push(node.name.text);
  ts.forEachChild(node, visit);
}
visit(ast);
// Overloads are distinct type signatures for one installed operation.
const declared = [...new Set(signatures)];
const typeFixture = join(output, 'persistence-types.ts');
writeFileSync(typeFixture, SDK_CONTRACT_TYPE_FIXTURE);
const typeProgram = ts.createProgram(
  [typeFixture, join(project.root, 'scripts/game-sdk.d.ts')],
  {
    noEmit: true,
    strict: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    types: [],
  },
);
assert.deepEqual(
  ts
    .getPreEmitDiagnostics(typeProgram)
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
  [],
);
assert.deepEqual([...gameSdkOperationNames()].sort(), [...declared].sort());
const mutableNames = gameSdkOperationNames();
mutableNames.clear();
assert.equal(gameSdkOperationNames().size, declared.length);
assert.deepEqual(
  description.operations.map((o) => o.name).sort(),
  declared.sort(),
);
assert.equal(new Set(declared).size, declared.length);
for (const version of [2, 3, 4, 5, 6, 7, 8]) {
  const m = JSON.parse(original);
  m.version = `game-project/${version}`;
  if (version === 2) delete m.builtin_components;
  writeFileSync(path, JSON.stringify(m));
  const d = describeRuntimeSdk(project.root);
  validateRuntimeSdkDescription(d);
  for (const op of d.operations)
    assert.equal(
      op.state,
      version < op.minManifest
        ? 'requires-manifest-upgrade'
        : op.requiredCapability
          ? 'requires-capability-selection'
          : 'available',
    );
  assert.equal(d.contract, 'game-sdk-description/2');
  assert.equal(d.schemaId, 'aigame://schemas/game-sdk-description/2');
  const unselected = d.operations.filter((op) => op.requiredCapability);
  assert.deepEqual(
    unselected.map((op) => op.name).sort(),
    [
      'ctx.readAudio',
      'ctx.controlAudio',
      'ctx.readAnimation',
      'ctx.controlAnimation',
      'ctx.navigate',
      'ctx.updateNavigationObstacles',
      'ctx.readNavigationMesh',
      'ctx.cancelNavigation',
      'ctx.readNavigation',
      'ctx.commandPhysics',
      'ctx.destroyPhysicsObject',
      'ctx.instantiatePhysicsPrefab',
      'ctx.moveCharacter',
      'ctx.readCharacterMovement',
      'ctx.queryPhysicsSnapshot',
      'ctx.requestLoad',
      'ctx.requestSave',
      'ctx.requestScene',
      'ctx.takePersistenceResult',
    ].sort(),
  );
  assert(
    unselected.every(
      (op) =>
        op.state ===
        (version < op.minManifest
          ? 'requires-manifest-upgrade'
          : 'requires-capability-selection'),
    ),
  );
  writeFileSync(
    path,
    JSON.stringify({ ...m, persistence: 'native-persistence-mailbox/1' }),
  );
  const enabled = describeRuntimeSdk(project.root);
  validateRuntimeSdkDescription(enabled);
  for (const op of enabled.operations)
    assert.equal(
      op.state,
      version < op.minManifest
        ? 'requires-manifest-upgrade'
        : op.requiredCapability === 'native-persistence-mailbox/2' ||
            [
              'native-scene-physics/1',
              'native-physics-prefabs/1',
              'native-scene-navigation/1',
              'native-scene-animation/1',
              'native-scene-audio/1',
            ].includes(op.requiredCapability ?? '')
          ? 'requires-capability-selection'
          : 'available',
    );
  writeFileSync(
    path,
    JSON.stringify({ ...m, persistence: 'native-persistence-mailbox/2' }),
  );
  const scenesEnabled = describeRuntimeSdk(project.root);
  validateRuntimeSdkDescription(scenesEnabled);
  for (const op of scenesEnabled.operations)
    assert.equal(
      op.state,
      version < op.minManifest
        ? 'requires-manifest-upgrade'
        : [
              'native-scene-physics/1',
              'native-physics-prefabs/1',
              'native-scene-navigation/1',
              'native-scene-animation/1',
              'native-scene-audio/1',
            ].includes(op.requiredCapability ?? '')
          ? 'requires-capability-selection'
          : 'available',
    );
  assert.equal(d.limits.maxComponents, 65536);
  assert.equal(d.limits.maxValueNodes, 4096);
  assert.equal(d.limits.maxFieldPointerBytes, 4096);
  assert.equal(d.limits.maxBatchRequestChargeBytes, 65536);
}
for (const version of [2, 3, 4, 5, 6, 7, 8]) {
  for (const selectedVersion of [1, 2]) {
    const manifest = JSON.parse(original);
    manifest.version = `game-project/${version}`;
    if (version === 2) delete manifest.builtin_components;
    manifest.animation = {
      version: `native-scene-animation/${selectedVersion}`,
      source: 'animations/clocks.json',
      ...(selectedVersion === 2 ? { skins: 'animations/skins.json' } : {}),
    };
    writeFileSync(path, JSON.stringify(manifest));
    const selected = describeRuntimeSdk(project.root);
    if (version < (selectedVersion === 1 ? 5 : 7)) {
      assert.equal(selected.state, 'invalid-configuration');
      assert.equal(selected.operations.length, 0);
    } else {
      assert.equal(selected.state, 'selection-checked');
      for (const name of ['ctx.readAnimation', 'ctx.controlAnimation'])
        assert.equal(
          selected.operations.find((o) => o.name === name)!.state,
          'available',
        );
      assert.equal(selected.limits.maxAnimationCommandsPerTick, 256);
    }
  }
}
for (const animation of [
  null,
  { version: 'native-scene-animation/999', source: 'animations/clocks.json' },
  {
    version: 'native-scene-animation/2',
    source: '../escape.json',
    skins: 'animations/skins.json',
  },
  { version: 'native-scene-animation/2', source: 'animations/clocks.json' },
]) {
  writeFileSync(
    path,
    JSON.stringify({
      ...JSON.parse(original),
      version: 'game-project/7',
      animation,
    }),
  );
  assert.equal(describeRuntimeSdk(project.root).state, 'invalid-configuration');
}
writeFileSync(path, original);
for (const [version, dimension] of [
  [6, '2d'],
  [7, '3d'],
  [8, '2d'],
  [8, '3d'],
] as const) {
  const m = JSON.parse(original);
  m.version = `game-project/${version}`;
  m.physics = {
    version: 'native-scene-physics/1',
    dimension,
    gravity: dimension === '2d' ? [0, 0] : [0, 0, 0],
    capacity: 10,
    layers: [{ name: 'default', collidesWith: ['default'] }],
  };
  writeFileSync(path, JSON.stringify(m));
  const selected = describeRuntimeSdk(project.root);
  for (const name of ['ctx.moveCharacter', 'ctx.readCharacterMovement'])
    assert.equal(
      selected.operations.find((op) => op.name === name)!.state,
      version < 7
        ? 'requires-manifest-upgrade'
        : dimension === '3d'
          ? 'available'
          : 'requires-capability-selection',
    );
  assert.equal(
    selected.operations.find((op) => op.name === 'ctx.queryPhysicsSnapshot')!
      .state,
    'available',
  );
  validateRuntimeSdkDescription(selected);
  assert.equal(
    selected.operations.find(
      (op) => op.name === 'ctx.instantiatePhysicsPrefab',
    )!.state,
    'requires-capability-selection',
  );
  writeFileSync(
    path,
    JSON.stringify({ ...m, physics_prefabs: 'native-physics-prefabs/1' }),
  );
  const births = describeRuntimeSdk(project.root);
  assert.equal(
    births.operations.find((op) => op.name === 'ctx.instantiatePhysicsPrefab')!
      .state,
    'available',
  );
  validateRuntimeSdkDescription(births);
}
writeFileSync(path, original);
for (const value of [
  'native-persistence-mailbox/1',
  'native-persistence-mailbox/2',
  null,
  'native-persistence-mailbox/999',
]) {
  writeFileSync(
    path,
    JSON.stringify({ ...JSON.parse(original), persistence: value }),
  );
  const selected = describeRuntimeSdk(project.root);
  if (
    value === 'native-persistence-mailbox/1' ||
    value === 'native-persistence-mailbox/2'
  ) {
    const persistence = selected.operations.filter(
      (op) => op.requiredCapability === 'native-persistence-mailbox/1',
    );
    assert.equal(persistence.length, 3);
    assert(persistence.every((op) => op.state === 'available'));
    assert(persistence.every((op) => op.cost.includes('O(Q)')));
    assert.equal(
      selected.operations.find((op) => op.name === 'ctx.requestScene')!.state,
      value === 'native-persistence-mailbox/2'
        ? 'available'
        : 'requires-capability-selection',
    );
    assert(
      persistence
        .find((op) => op.name === 'ctx.requestSave')!
        .visibility.includes(
          'Studio default controller dispatch automatically',
        ),
    );
  } else {
    assert.equal(selected.state, 'invalid-configuration');
    assert.equal(selected.operations.length, 0);
  }
}
writeFileSync(path, original);
const copy = describeRuntimeSdk(project.root);
copy.operations[0]!.cost = 'corrupt';
copy.limits.maxComponents = 1;
copy.limitations.push('corrupt');
assert.deepEqual(describeRuntimeSdk(project.root), description);
const selectionMissingRequirement = {
  ...description.operations.find(
    (op) => op.state === 'requires-capability-selection',
  )!,
};
delete selectionMissingRequirement.requiredCapability;
const malformed: unknown[] = [
  {
    ...description,
    schemaId: 'aigame://schemas/game-sdk-description/1',
    contract: 'game-sdk-description/1',
  },
  { ...description, operations: [selectionMissingRequirement] },
  {
    ...description,
    operations: [{ ...description.operations[0], state: 'unknown' }],
  },
  { ...description, qualification: 'PASSED' },
  { ...description, implementation: 'complete' },
  { ...description, extra: true },
  { ...description, sdkVersion: null },
  { ...description, operations: [{ ...description.operations[0], cost: '' }] },
  {
    ...description,
    operations: [{ ...description.operations[0], instrumentation: 'ENFORCED' }],
  },
  { ...description, evidence: { ...description.evidence, status: 'VERIFIED' } },
  { ...description, limits: { maxComponents: -1 } },
];
for (const value of malformed)
  assert.throws(() => validateRuntimeSdkDescription(value), {
    code: 'NATIVE_SDK_DESCRIPTION_INVALID',
  });
for (const bad of [
  '{',
  ' '.repeat(1024 * 1024 + 1),
  JSON.stringify({ ...JSON.parse(original), version: 'game-project/999' }),
]) {
  writeFileSync(path, bad);
  const d = describeRuntimeSdk(project.root);
  assert.equal(d.state, 'invalid-configuration');
  assert.equal(d.operations.length, 0);
  assert.equal(d.sdkVersion, null);
}
unlinkSync(path);
assert.equal(describeRuntimeSdk(project.root).state, 'invalid-configuration');
writeFileSync(path, original);
const escape = join(output, 'escape');
mkdirSync(escape);
symlinkSync(join(project.root, 'scripts'), join(escape, 'scripts'), 'junction');
assert.equal(describeRuntimeSdk(escape).state, 'invalid-configuration');
manager.closeProject();
const mixedProject = manager.createProject({
  parentDirectory: output,
  directoryName: 'mixed',
  name: 'Mixed SDK discovery',
  preset: 'empty',
  initializeGit: false,
});
const mixedManifestPath = join(mixedProject.root, 'scripts/runtime.json');
const mixedManifest = JSON.parse(readFileSync(mixedManifestPath, 'utf8'));
writeFileSync(
  mixedManifestPath,
  JSON.stringify({
    ...mixedManifest,
    animation: {
      version: 'native-scene-animation/2',
      source: 'animations/clocks.json',
      skins: 'animations/skins.json',
    },
  }),
);
const mixedDescription = describeRuntimeSdk(mixedProject.root);
assert.equal(
  mixedDescription.operations.find((o) => o.name === 'ctx.controlAnimation')!
    .state,
  'available',
);
assert.equal(mixedDescription.manifestVersion, 'game-project/8');
assert.equal(mixedDescription.state, 'selection-checked');
validateRuntimeSdkDescription(mixedDescription);
const mixedMcp = spawnSync(
  process.execPath,
  [
    resolve('studio/server/engine-mcp-server.ts'),
    '--project',
    mixedProject.root,
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
    input:
      JSON.stringify({
        jsonrpc: '2.0',
        id: 81,
        method: 'tools/call',
        params: { name: 'runtime.sdk.describe', arguments: {} },
      }) + '\n',
  },
);
assert.equal(mixedMcp.status, 0, mixedMcp.stderr);
const mixedReply = mixedMcp.stdout
  .trim()
  .split(/\r?\n/u)
  .map((line) => JSON.parse(line))
  .find((m) => m.id === 81);
assert(mixedReply && !mixedReply.result.isError, mixedMcp.stdout);
assert.deepEqual(mixedReply.result.structuredContent, mixedDescription);
manager.closeProject();
manager.openProject(project.root);
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
try {
  const beforeRuntime = registry.runtimeSnapshot();
  const readResult = registry.execute('runtime.sdk.describe');
  assert.equal(readResult.changed, false);
  assert.equal(readResult.refresh, 'none');
  assert(!('snapshot' in readResult));
  assert.deepEqual(registry.runtimeSnapshot(), beforeRuntime);
  assert.deepEqual(readResult.data, description);
  const requests = [
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'runtime.sdk.describe', arguments: {} },
    },
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'capabilities.list', arguments: {} },
    },
    { jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} },
  ];
  const child = spawnSync(
    process.execPath,
    [resolve('studio/server/engine-mcp-server.ts'), '--project', project.root],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
      env: {
        ...process.env,
        AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'),
        AIGAME_STUDIO_WORLD_RUNTIME: resolve('target/debug/game-runtime.exe'),
      },
      input: requests.map((r) => JSON.stringify(r)).join('\n') + '\n',
    },
  );
  assert.equal(child.status, 0, child.stderr);
  const replies = child.stdout
    .trim()
    .split(/\r?\n/u)
    .map((line) => JSON.parse(line));
  const one = replies.find((r) => r.id === 1),
    two = replies.find((r) => r.id === 2),
    three = replies.find((r) => r.id === 3);
  assert(!one.result.isError, child.stdout);
  assert.deepEqual(one.result.structuredContent, description);
  assert.deepEqual(two.result.structuredContent.runtimeSdk, description);
  assert(
    three.result.tools.some(
      (t: { name: string }) => t.name === 'runtime.sdk.describe',
    ),
  );
  assert.equal(readFileSync(path, 'utf8'), original);
  writeFileSync(join(output, 'mcp.json'), JSON.stringify(replies, null, 2));
} finally {
  registry.dispose();
  manager.closeProject();
}
assert.throws(
  () =>
    manager.createProject({
      parentDirectory: output,
      name: 'Old SDK',
      runtimeSdk: 'legacy-v1' as never,
    }),
  /Only Game SDK/,
);
const old = describeRuntimeSdk(output);
assert.equal(old.state, 'invalid-configuration');
assert.equal(old.backend, 'game-runtime');
assert.deepEqual(old.operations, []);
await build({
  configFile: false,
  logLevel: 'warn',
  build: {
    outDir: join(output, 'bundle'),
    target: 'node22',
    lib: {
      entry: resolve('studio/capabilities/game-sdk-description.ts'),
      formats: ['es'],
      fileName: () => 'sdk.js',
    },
    rolldownOptions: { external: (id) => id.startsWith('node:') },
  },
});
const isolated = mkdtempSync(join(tmpdir(), 'r10-sdk-description-'));
cpSync(join(output, 'bundle/sdk.js'), join(isolated, 'sdk.mjs'));
mkdirSync(join(isolated, 'project/scripts'), { recursive: true });
cpSync(
  join(project.root, 'project.aigame.json'),
  join(isolated, 'project/project.aigame.json'),
);
writeFileSync(join(isolated, 'project/scripts/runtime.json'), original);
writeFileSync(
  join(isolated, 'check.mjs'),
  `import assert from 'node:assert/strict';import { describeRuntimeSdk, validateRuntimeSdkDescription } from './sdk.mjs';const d=describeRuntimeSdk('./project');assert.equal(d.operations.length,${declared.length});assert.equal(d.state,'selection-checked');assert.equal(d.contract,'game-sdk-description/2');assert(d.operations.filter(op=>op.requiredCapability).every(op=>op.state===(Number(d.manifestVersion.split('/')[1])<op.minManifest?'requires-manifest-upgrade':'requires-capability-selection')));assert.throws(()=>validateRuntimeSdkDescription({...d,qualification:'PASSED'}));console.log('PASS isolated SDK discovery');`,
);
const bundled = spawnSync(process.execPath, ['check.mjs'], {
  cwd: isolated,
  encoding: 'utf8',
  windowsHide: true,
  timeout: 30000,
});
assert.equal(bundled.status, 0, bundled.stderr);
writeFileSync(join(output, 'bundle-output.txt'), bundled.stdout);
const files = [
  'studio/capabilities/game-sdk-description.ts',
  'studio/capabilities/runtime-support.ts',
  'studio/workspace/studio-command-registry.ts',
  'studio/server/engine-mcp-server.ts',
  'schemas/game-sdk-description.schema.json',
  'scripts/check-r10-native-sdk-description.ts',
  'docs/testing/R10-NATIVE-SDK-DESCRIPTION-v2.json',
  'docs/testing/R10-ANIMATION-SDK-DISCOVERY-v1.json',
  'studio/compiler/native-animation.ts',
  sdkFile,
  join(output, 'bundle/sdk.js'),
  'package.json',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      ...(process.env.CAPABILITY_EVIDENCE_EXECUTION_ID
        ? { executionId: process.env.CAPABILITY_EVIDENCE_EXECUTION_ID }
        : {}),
      qualification: 'NOT_RUN',
      operations: declared,
      persistenceTypeChecks: 'PASS',
      mixedTypeAndMcpChecks: 'PASS',
      animationSelectionAndMcpChecks: 'PASS',
      malformedCases: malformed.length,
      isolatedDirectory: isolated,
      hashes: Object.fromEntries(
        files.map((f) => [
          f,
          createHash('sha256').update(readFileSync(f)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
if (process.env.CAPABILITY_EVIDENCE_REPORT)
  cpSync(join(output, 'result.json'), process.env.CAPABILITY_EVIDENCE_REPORT, {
    errorOnExist: true,
    force: false,
  });
console.log(
  'PASS native SDK discovery, MCP parity and isolated bundle',
  output,
);
