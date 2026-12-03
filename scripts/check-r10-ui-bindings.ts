import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { NativeStudioRuntime } from '../studio/workspace/runtime-control-service.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
const base = resolve('artifacts/r10-ui-bindings-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const root = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'settings'),
  engineVersion: 'test',
}).createProject({
  parentDirectory: out,
  directoryName: 'project',
  name: 'UI bindings',
  preset: 'empty-2d',
  initializeGit: false,
}).root;
cpSync('fixtures/r10/native-project', root, { recursive: true });
cpSync('tests/fixtures/r10-ui-source/menu.ui.json', join(root, 'menu.ui.json'));
const write = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value));
const manifest = JSON.parse(
  readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
);
manifest.ui = { version: 'native-ui-catalog/2', source: 'ui-catalog.json' };
manifest.input_actions = { 'input:first': 'number', 'input:second': 'number' };
write('scripts/runtime.json', manifest);
const bindings = [
  { node: 'menu:start', action: 'input:first' },
  { node: 'menu:clip', action: 'input:second' },
];
const catalog = {
  version: 'native-ui-catalog/2',
  documents: [{ id: 'ui:menu', source: 'menu.ui.json', bindings }],
};
write('ui-catalog.json', catalog);
writeFileSync(
  join(root, 'scripts/movement.ts'),
  `export const movement={onFixedUpdate(ctx){
 const field={object:'fixture:actor',component:'instance:position',pointer:'/x'};
 let [value]=ctx.readBatch([field]);
 for(const event of ctx.inputEvents()) {
   if(event.phase!=='value'||event.value!==1)throw Error('Unexpected UI event');
   value=value*10+(event.action==='input:first'?1:2);
 }
 ctx.writeBatch([{...field,value}]);
}};`,
);
const files = [
  ...nativeRuntimeEvidenceSources(),
  'scripts/check-r10-ui-bindings.ts',
  'docs/testing/R10-UI-BINDINGS-v1.json',
  'target/debug/game-runtime.exe',
  'target/debug/ui-runtime.exe',
];
const hashes = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const before = hashes(),
  cases: string[] = [];
const runtime = new NativeStudioRuntime(
  root,
  resolve('target/debug/game-runtime.exe'),
  () => {},
);
const trace = async () =>
  (await runtime.execute('runtime.read_trace', {
    components: [{ object: 'fixture:actor', component: 'instance:position' }],
  })) as {
    pendingInputs: number;
    observation: { components: Array<{ component: { value: { x: number } } }> };
  };
let error: string | undefined;
try {
  for (const bad of [
    [{ node: 'menu:title', action: 'input:first' }],
    [{ node: 'menu:start', action: 'input:unknown' }],
    [bindings[0], bindings[0]],
  ]) {
    write('ui-catalog.json', {
      ...catalog,
      documents: [{ ...catalog.documents[0], bindings: bad }],
    });
    assert.throws(() => prepareNativeProjectDefinition(root), {
      code: 'NATIVE_UI_CATALOG_INVALID',
    });
  }
  write('ui-catalog.json', catalog);
  cases.push('binding-admission-rejects-label-unknown-action-and-duplicate');
  await runtime.execute('runtime.start', { ticks: 1, continuous: false });
  const selected = await runtime.openUiDocument('ui:menu', [1280, 720]);
  const key = async (key: 'tab' | 'enter') => {
    await runtime.uiInput(selected.token, {
      type: 'key_down',
      key,
      shift: false,
    });
    return runtime.uiInput(selected.token, { type: 'key_up', key });
  };
  await key('tab');
  await key('enter');
  await key('enter');
  await key('tab');
  await key('enter');
  assert.equal((await trace()).pendingInputs, 3);
  await runtime.execute('runtime.step_tick', {});
  assert.equal(
    (await trace()).observation.components[0]?.component.value.x,
    112,
  );
  await runtime.execute('runtime.step_tick', {});
  assert.equal(
    (await trace()).observation.components[0]?.component.value.x,
    112,
  );
  cases.push('three-activations-delivered-in-order-once-no-held-repeat');
  const preview = await runtime.openUi('menu.ui.json', [1280, 720]);
  await runtime.uiInput(preview.token, {
    type: 'pointer_down',
    point: [180, 210],
  });
  await runtime.uiInput(preview.token, {
    type: 'pointer_up',
    point: [180, 210],
  });
  assert.equal((await trace()).pendingInputs, 0);
  cases.push('source-preview-does-not-dispatch-gameplay');
  const bound = await runtime.openUiDocument('ui:menu', [1280, 720]);
  for (let i = 0; i < 256; i++)
    runtime.queueInput({ action: 'input:first', value: 1 });
  await runtime.uiInput(bound.token, {
    type: 'pointer_down',
    point: [180, 210],
  });
  await assert.rejects(
    runtime.uiInput(bound.token, { type: 'pointer_up', point: [180, 210] }),
    { code: 'NATIVE_INPUT_QUEUE_LIMIT' },
  );
  assert.equal((await trace()).pendingInputs, 256);
  cases.push('queue-overload-explicitly-rejected-without-extra-event');
  await runtime.execute('runtime.restart', { ticks: 1, continuous: false });
  await assert.rejects(runtime.uiInput(bound.token, { type: 'blur' }), {
    code: 'NATIVE_UI_SESSION_STALE',
  });
  assert.equal((await trace()).pendingInputs, 0);
  assert.equal((await trace()).observation.components[0]?.component.value.x, 0);
  cases.push('restart-cancels-old-session-events-and-token');
  assert.deepEqual(hashes(), before);
} catch (e) {
  error = String(e instanceof Error ? e.stack : e);
} finally {
  await runtime.stop();
}
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      status: error ? 'FAIL' : 'PASS',
      error,
      cases,
      before,
      after: hashes(),
      player: false,
      autoMount: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: error ? 'FAIL' : 'PASS', out, error }));
if (error) process.exitCode = 1;
