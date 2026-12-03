import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { nativeUiDelivery } from '../studio/compiler/native-ui-delivery.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { compileNativeUiCatalog } from '../studio/compiler/native-ui-catalog.ts';
import { NativeStudioRuntime } from '../studio/workspace/runtime-control-service.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { checkUiStateProjection } from './r10/native-ui-state-projection-fixture.ts';
import { checkUiStateBridge } from './r10/native-ui-state-bridge-fixture.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { NativeUiHost } from '../studio/runtime-host/native-ui-host.ts';

const base = resolve('artifacts/r10-native-ui-state-source-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-')),
  root = join(output, 'project');
new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: 'test',
}).createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'UI state bindings',
  preset: 'empty-2d',
  initializeGit: false,
});
createNativeAccessFixture(root);
const read = (path: string) =>
  JSON.parse(readFileSync(join(root, path), 'utf8'));
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value));
const key = { object: 'fixture:object-0', component: 'instance:ui' };
const state = (text: string) => ({
  schemaVersion: 'native-ui-state/1',
  text,
  visible: true,
  enabled: true,
});
const scene = read('scenes/main.game.json');
scene.objects[0].components.push({
  id: key.component,
  type: 'ui:state',
  enabled: true,
  data: state('初始'),
});
put('scenes/main.game.json', scene);
const manifest = read('scripts/runtime.json');
manifest.ui = { version: 'native-ui-catalog/4', source: 'ui-catalog.json' };
manifest.systems[0].writable.push(key);
put('scripts/runtime.json', manifest);
const catalog = {
  version: 'native-ui-catalog/4',
  entry: 'ui:main',
  documents: [
    {
      id: 'ui:main',
      source: 'menu.ui.json',
      bindings: [],
      stateBindings: [{ node: 'label', key, maxTextBytes: 12 }],
    },
  ],
};
put('ui-catalog.json', catalog);
const node = (id: string, text: string) => ({
  id,
  parent: null,
  kind: 'label',
  anchors_min: [0, 0],
  anchors_max: [0, 0],
  offsets: [0, 0, 100, 40],
  visible: true,
  enabled: true,
  clip_children: false,
  text,
});
const document = {
  version: 'native-ui-document/1',
  nodes: [node('static', '固定'), node('label', '初始')],
};
put('menu.ui.json', document);
writeFileSync(
  join(root, 'scripts/work.ts'),
  `export const update={onFixedUpdate(ctx){if(ctx.tick<2)ctx.writeField('fixture:object-0','instance:ui','/text','分数'+ctx.tick)}};`,
);
const load = () => prepareNativeProjectDefinition(root);
const definition = load();
assert.equal(
  (definition.command.registry as { schemaVersion: string }).schemaVersion,
  'native-registry/3',
);
assert.equal(definition.ui!.stateDocuments![0]!.staticTextBytes, 6);
const cases = ['computed-static-utf8'];
const projectionWork = checkUiStateProjection();
const bridgeChecks = checkUiStateBridge();
cases.push('indexed-shared-state-coalescing-disable-remove');
function reject(path: string, value: unknown, name: string) {
  const previous = readFileSync(join(root, path));
  try {
    put(path, value);
    assert.throws(load);
    cases.push(name);
  } finally {
    writeFileSync(join(root, path), previous);
  }
}
reject(
  'ui-catalog.json',
  { ...catalog, documents: [{ ...catalog.documents[0], staticTextBytes: 0 }] },
  'forged-total',
);
for (const [name, binding] of [
  [
    'missing-node',
    { ...catalog.documents[0]!.stateBindings[0], node: 'missing' },
  ],
  [
    'missing-component',
    {
      ...catalog.documents[0]!.stateBindings[0],
      key: { ...key, component: 'instance:missing' },
    },
  ],
  [
    'initial-over-budget',
    { ...catalog.documents[0]!.stateBindings[0], maxTextBytes: 5 },
  ],
  [
    'aggregate-over-budget',
    { ...catalog.documents[0]!.stateBindings[0], maxTextBytes: 65536 },
  ],
] as const)
  reject(
    'ui-catalog.json',
    {
      ...catalog,
      documents: [{ ...catalog.documents[0], stateBindings: [binding] }],
    },
    name,
  );
reject(
  'ui-catalog.json',
  {
    ...catalog,
    documents: [
      {
        ...catalog.documents[0],
        stateBindings: [
          ...catalog.documents[0]!.stateBindings,
          ...catalog.documents[0]!.stateBindings,
        ],
      },
    ],
  },
  'duplicate-node',
);
reject(
  'menu.ui.json',
  {
    ...document,
    nodes: [
      document.nodes[0],
      { ...document.nodes[1], kind: 'panel', text: '' },
    ],
  },
  'panel-reservation',
);
const wrongScene = structuredClone(scene);
wrongScene.objects[0].components.at(-1).type = 'fixture:state';
reject('scenes/main.game.json', wrongScene, 'wrong-component-type');
const custom = read('capabilities/components.json');
reject(
  'capabilities/components.json',
  {
    ...custom,
    components: [
      ...custom.components,
      { type: 'ui:state', label: 'forged', fields: [] },
    ],
  },
  'schema-override',
);
put('ui-catalog.json', {
  ...catalog,
  documents: [
    {
      ...catalog.documents[0],
      stateBindings: [
        { ...catalog.documents[0]!.stateBindings[0], maxTextBytes: 13 },
      ],
    },
  ],
});
assert.notEqual(
  load().command.project_revision,
  definition.command.project_revision,
);
put('ui-catalog.json', catalog);
cases.push('revision-bound');
const delivered = nativeUiDelivery(root, definition.ui)!;
assert.equal(delivered.version, 'native-ui-bundle/2');
assert.deepEqual(
  delivered.documents[0]!.stateBindings,
  definition.ui!.stateDocuments![0]!.bindings,
);
cases.push('player-export-preserves-state-bindings');
put('secondary.ui.json', { ...document, nodes: [node('label', '')] });
reject(
  'ui-catalog.json',
  {
    ...catalog,
    documents: [
      ...catalog.documents,
      {
        id: 'ui:secondary',
        source: 'secondary.ui.json',
        bindings: [],
        stateBindings: [{ node: 'label', key, maxTextBytes: 5 }],
      },
    ],
  },
  'shared-state-smallest-budget',
);
assert.throws(() =>
  compileNativeUiCatalog(
    { version: 'native-ui-catalog/3', source: 'ui-catalog.json' },
    (path) =>
      path === 'ui-catalog.json'
        ? JSON.stringify({ ...catalog, version: 'native-ui-catalog/3' })
        : readFileSync(join(root, path), 'utf8'),
  ),
);
cases.push('old-catalog-rejects-state-bindings');
const binary = resolve('target/debug/game-runtime.exe');
put('large.ui.json', {
  version: 'native-ui-document/1',
  nodes: Array.from({ length: 4096 }, (_, i) => node(`label:${i}`, '')),
});
const sources = [
  ...nativeRuntimeEvidenceSources(),
  binary,
  'schemas/native-ui-state-component.json',
  'studio/compiler/native-ui-delivery.ts',
  'scripts/check-r10-native-ui-state-source.ts',
  'docs/testing/R10-NATIVE-UI-STATE-SOURCE-v1.json',
  'docs/testing/R10-NATIVE-UI-STATE-PROJECTION-v1.json',
  'docs/testing/R10-NATIVE-UI-STATE-BRIDGE-v1.json',
  'docs/testing/R10-NATIVE-UI-STUDIO-COMMIT-v1.json',
  'target/debug/ui-runtime.exe',
  ...readdirSync('crates/ui/src', { recursive: true })
    .filter(
      (path): path is string =>
        typeof path === 'string' && path.endsWith('.rs'),
    )
    .map((path) => join('crates/ui/src', path)),
  'scripts/r10/native-ui-state-projection-fixture.ts',
  'scripts/r10/native-ui-state-bridge-fixture.ts',
  ...readdirSync(root, { recursive: true })
    .filter(
      (path): path is string =>
        typeof path === 'string' && statSync(join(root, path)).isFile(),
    )
    .map((path) => join(root, path)),
];
const hashes = () =>
  Object.fromEntries(
    sources.map((path) => [
      path,
      createHash('sha256').update(readFileSync(path)).digest('hex'),
    ]),
  );
const before = hashes();
const large = await NativeUiHost.openSource(
  { projectRoot: root, executable: resolve('target/debug/ui-runtime.exe') },
  'large.ui.json',
  [1280, 720],
);
try {
  const patches = Array.from({ length: 4096 }, (_, i) => ({
    node: `label:${i}`,
    fields: { text: 'committed' },
  }));
  await assert.rejects(large.host.patchBatchProjection(patches.slice(0, 257)));
  const result = await large.host.patchDocumentProjection(patches);
  assert.equal(result.nodes.length, 4096);
  assert.equal(result.visited, 4096);
  const idle = await large.host.patchDocumentProjection(patches);
  assert.equal(idle.visited, 0);
  assert.equal(idle.revision, result.revision);
  await assert.rejects(
    large.host.patchDocumentProjection([
      ...patches,
      { node: 'missing', fields: { text: 'bad' } },
    ]),
  );
  assert.equal((await large.host.snapshot()).revision, result.revision);
  cases.push('real-ui-process-4096-node-atomic-document');
} finally {
  await large.host.dispose();
}
writeFileSync(join(output, 'inputs.json'), JSON.stringify(before, null, 2));
const session = await NativeProjectSession.open(root, binary, {
  observe: true,
  componentObservation: 'presentation-components/4',
});
try {
  const saved = await session.checkpoint();
  const initial = session.takeUiStateChanges()!;
  assert.equal(initial.replace, true);
  assert.deepEqual(initial.changes, [
    {
      document: 'ui:main',
      node: 'label',
      fields: { text: '初始', visible: true, enabled: true },
    },
  ]);
  assert.equal(session.takeUiStateChanges(), undefined);
  const receipt = await session.advance([[], []]);
  assert.equal(receipt.failure, null);
  const at2 = await session.checkpoint();
  const update = session.takeUiStateChanges()!;
  assert.equal(update.replace, false);
  assert.deepEqual(update.changes, [
    {
      document: 'ui:main',
      node: 'label',
      fields: { text: '分数1', visible: true, enabled: true },
    },
  ]);
  assert(Object.isFrozen(update.changes[0]!.fields));
  assert.deepEqual(session.uiStateSnapshot('ui:main'), [
    { node: 'label', fields: update.changes[0]!.fields },
  ]);
  const snapshot = at2 as {
    components: Array<[typeof key, { value: unknown }]>;
  };
  assert.deepEqual(
    snapshot.components.find(
      ([id]) => id.object === key.object && id.component === key.component,
    )![1].value,
    state('分数1'),
  );
  await session.restore(saved);
  assert.deepEqual(session.takeUiStateChanges(), initial);
  await session.advance([[], []]);
  assert.deepEqual(await session.checkpoint(), at2);
  session.takeUiStateChanges();
  const work = session.uiStateWork;
  for (let i = 0; i < 16; i++)
    await session.advance(Array.from({ length: 8 }, () => []));
  assert.deepEqual(session.uiStateWork, work);
  assert.equal(session.takeUiStateChanges(), undefined);
  cases.push('committed-ui-projection-restore-and-128-idle-ticks');
  cases.push('ordinary-project-execution-and-restore');
} finally {
  await session.close();
}
const manifestBytes = readFileSync(join(root, 'scripts/runtime.json'));
try {
  put('scripts/runtime.json', {
    ...manifest,
    systems: manifest.systems.map(
      (system: { writable: Array<typeof key> }) => ({
        ...system,
        writable: system.writable.filter(
          (id) => id.component !== key.component,
        ),
      }),
    ),
  });
  const denied = await NativeProjectSession.open(root, binary, {
    observe: true,
    componentObservation: 'presentation-components/4',
  });
  try {
    const before = await denied.checkpoint();
    denied.takeUiStateChanges();
    const receipt = await denied.advance([[]]);
    assert(receipt.failure);
    assert.deepEqual(await denied.checkpoint(), before);
    assert.equal(denied.takeUiStateChanges(), undefined);
    cases.push('guest-writer-permission-preserved');
  } finally {
    await denied.close();
  }
} finally {
  writeFileSync(join(root, 'scripts/runtime.json'), manifestBytes);
}
assert.deepEqual(hashes(), before);
const publications: import('../studio/contracts/native-ui-protocol.ts').NativeUiStatePublication[] =
  [];
const host = new NativeStudioRuntime(
  root,
  binary,
  () => {},
  (value) => publications.push(value),
);
const worker = await NativeSessionHost.open(root, binary, {
  observe: true,
  render: true,
  componentObservation: 'presentation-components/4',
});
try {
  const saved = await worker.checkpoint();
  assert.equal(worker.uiStateSnapshot('ui:main')![0]!.fields.text, '初始');
  assert.equal(worker.takeUiStateChanges()!.replace, true);
  await worker.advanceSummary([[], []]);
  assert.equal(worker.uiStateSnapshot('ui:main')![0]!.fields.text, '分数1');
  assert.equal(worker.takeUiStateChanges()!.changes.length, 1);
  const work = worker.uiStateWork;
  for (let i = 0; i < 16; i++)
    await worker.advanceSummary(Array.from({ length: 8 }, () => []));
  assert.deepEqual(worker.uiStateWork, work);
  assert.equal(worker.takeUiStateChanges(), undefined);
  await worker.restore(saved);
  assert.equal(worker.uiStateSnapshot('ui:main')![0]!.fields.text, '初始');
  assert.equal(worker.takeUiStateChanges()!.replace, true);
  cases.push('real-worker-incremental-ui-restore-and-128-idle-ticks');
} finally {
  await worker.close();
}
assert.equal(worker.uiStateSnapshot('ui:main'), undefined);
try {
  await host.execute('runtime.start', { ticks: 1, continuous: false });
  const ui = await host.openUiDocument('ui:main', [1280, 720]);
  const text = async () =>
    (
      (await host.uiSnapshot(ui.token)).nodes as { id: string; text: string }[]
    ).find((node) => node.id === 'label')!.text;
  assert.equal(await text(), '分数0');
  await assert.rejects(host.uiPatch(ui.token, 'label', { text: 'override' }), {
    code: 'NATIVE_UI_STATE_AUTHORITATIVE',
  });
  await assert.rejects(host.uiPatch(ui.token, 'static', { text: 'expanded' }), {
    code: 'NATIVE_UI_STATE_AUTHORITATIVE',
  });
  await host.execute('runtime.step_tick', {});
  assert.equal(await text(), '分数1');
  assert(
    publications.some(
      (value) =>
        value.token === ui.token &&
        value.updates.some(
          (update) => (update.node as { text: string }).text === '分数1',
        ),
    ),
  );
  const published = publications.length;
  const current = host.summary();
  await host.execute('runtime.advance_ticks', {
    ticks: 8,
    sessionId: current.sessionId,
    generation: current.generation,
    expectedTick: current.tick,
  });
  assert.equal(publications.length, published);
  cases.push('real-studio-script-to-ui-kernel-and-publication');
} finally {
  await host.stop();
}
assert.deepEqual(hashes(), before);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      result: 'PASS',
      projectionWork,
      bridgeChecks,
      cases,
      windowPresentation: false,
      performanceQualification: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ output, cases }));
