import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { prepareNativeProject } from '../studio/compiler/native-project-loader.ts';

const fixture = resolve('fixtures/r10/native-project');
const project = mkdtempSync(join(tmpdir(), 'r10-native-project-'));
cpSync(fixture, project, { recursive: true });
const command = prepareNativeProject(project);
assert.equal(
  prepareNativeProject(project).project_revision,
  command.project_revision,
);
assert.deepEqual(command.objects, ['fixture:actor', 'fixture:empty']);
assert.equal(command.components[0]![0].component, 'instance:position');
assert.equal(command.components[0]![1].component_type, 'fixture:position');
const scenePath = join(project, 'scenes/main.game.json');
const original = readFileSync(scenePath, 'utf8');
const changedScene = JSON.parse(original);
changedScene.objects[0].components[0].data.x = 5;
writeFileSync(scenePath, JSON.stringify(changedScene));
const changedCommand = prepareNativeProject(project);
assert.notEqual(changedCommand.project_revision, command.project_revision);
writeFileSync(scenePath, original);
const scene = JSON.parse(original);
scene.objects[0].parentId = 'fixture:empty';
writeFileSync(scenePath, JSON.stringify(scene));
assert.throws(() => prepareNativeProject(project), {
  code: 'NATIVE_SCENE_SEMANTICS_UNSUPPORTED',
});
writeFileSync(scenePath, original);
const manifestPath = join(project, 'scripts/runtime.json');
const originalManifest = readFileSync(manifestPath, 'utf8');
const manifest = JSON.parse(originalManifest);
manifest.modules[0].source = '../outside.ts';
writeFileSync(manifestPath, JSON.stringify(manifest));
assert.throws(() => prepareNativeProject(project), {
  code: 'WORKSPACE_PATH_INVALID',
});
writeFileSync(manifestPath, originalManifest);
const sourcePath = join(project, 'scripts/movement.ts');
const source = readFileSync(sourcePath, 'utf8');
writeFileSync(sourcePath, `${source}\n// changed source revision\n`);
assert.notEqual(
  prepareNativeProject(project).project_revision,
  command.project_revision,
);
writeFileSync(sourcePath, 'export const broken = ;');
assert.throws(() => prepareNativeProject(project), {
  code: 'NATIVE_COMPILE_FAILED',
});
writeFileSync(sourcePath, source);

const binary = resolve(
  `target/debug/game-runtime${process.platform === 'win32' ? '.exe' : ''}`,
);
const client = new NativeRuntimeClient({
  executable: binary,
  projectRoot: project,
});
async function call(command: unknown, ok = true) {
  if (ok) return client.request<ReturnType<typeof JSON.parse>>(command);
  try {
    await client.request(command);
  } catch (error) {
    return error;
  }
  assert.fail('Expected native request rejection.');
}
try {
  const opened = await call(command);
  const advance = {
    op: 'advance',
    request: {
      protocol: 'native-session/6',
      session: opened.session,
      revision: opened.revision,
      sequence: 0,
      expected_tick: 0,
      ticks: 8,
      inputs: [
        [{ action: 'input:move', phase: 'value', value: 2 }],
        [],
        [],
        [],
        [],
        [],
        [],
        [],
      ],
    },
  };
  const receipt = await call(advance);
  assert.equal(receipt.next_tick, 8);
  assert.deepEqual(await call(advance), receipt);
  const snapshot = await call({
    op: 'checkpoint',
    session: opened.session,
    revision: opened.revision,
  });
  assert.equal(snapshot.components[0][1].value.x, 16);
  assert.deepEqual(snapshot.objects, ['fixture:actor', 'fixture:empty']);
  const conflict = await call(
    {
      op: 'restore',
      expected_session: opened.session,
      expected_revision: opened.revision,
      project_revision: changedCommand.project_revision,
      input_actions: command.input_actions,
      registry: command.registry,
      modules: command.modules,
      systems: command.systems,
      checkpoint: snapshot,
    },
    false,
  );
  assert.equal(conflict.code, 'SDK_REVISION_CONFLICT');
  const declarationsConflict = await call(
    {
      op: 'restore',
      expected_session: opened.session,
      expected_revision: opened.revision,
      project_revision: command.project_revision,
      input_actions: { ...command.input_actions, 'input:extra': 'boolean' },
      registry: command.registry,
      modules: command.modules,
      systems: command.systems,
      checkpoint: snapshot,
    },
    false,
  );
  assert.equal(declarationsConflict.code, 'SDK_REVISION_CONFLICT');
  assert.deepEqual(
    await call({
      op: 'checkpoint',
      session: opened.session,
      revision: opened.revision,
    }),
    snapshot,
  );
  await call({
    op: 'close',
    session: opened.session,
    revision: opened.revision,
  });
  console.log(
    `PASS native project: shared adapter, disk Scene/registry, TS compilation, input movement x=16, exact retry; child PID ${client.pid}`,
  );
} finally {
  await client.dispose();
}
