import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { NativeUiSessionOwner } from '../studio/runtime-host/native-ui-session-owner.ts';
import { NativeStudioRuntime } from '../studio/workspace/runtime-control-service.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { nativeMcpClient } from './r10/native-mcp-client.ts';
import { NATIVE_UI_TOOLS } from '../studio/commands/native-ui-tool-descriptors.ts';
import { dispatchNativeUi } from '../studio/electron/native-ui-command-bridge.ts';
import { nativeUiCommandPort } from '../studio/electron/renderer/native-ui-command-port.ts';
import { commandResult } from '../studio/commands/command-result.ts';

const base = resolve('artifacts/r10-ui-session-owner-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const files = [
  ...nativeRuntimeEvidenceSources(),
  'scripts/check-r10-ui-session-owner.ts',
  'docs/testing/R10-UI-STATE-PROJECTION-v1.json',
  'docs/testing/R10-UI-SESSION-OWNER-v1.json',
  'studio/runtime-host/native-ui-session-owner.ts',
  'studio/workspace/runtime-control-service.ts',
  'studio/commands/native-ui-commands.ts',
  'studio/commands/native-ui-tool-descriptors.ts',
  'studio/server/engine-mcp-server.ts',
  'studio/electron/native-ui-command-bridge.ts',
  'studio/electron/renderer/native-ui-command-port.ts',
  'studio/electron/contracts.ts',
  'studio/electron/preload.ts',
  'studio/electron/main.ts',
  'scripts/r10/native-mcp-client.ts',
  'studio/workspace/studio-command-registry.ts',
  'studio/runtime-host/native-ui-host.ts',
  'studio/compiler/native-ui-source.ts',
  'studio/contracts/native-ui-protocol.ts',
  'studio/runtime-host/adapters/native-ui-client.ts',
  'studio/runtime-host/adapters/native-runtime-client.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'target/debug/ui-runtime.exe',
  'target/debug/game-runtime.exe',
];
const hashes = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const before = hashes();
const cases: string[] = [];
let failure: string | undefined;
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'settings'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: out,
  directoryName: 'project',
  name: 'UI owner',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-project'), project.root, {
  recursive: true,
});
cpSync(
  resolve('tests/fixtures/r10-ui-source/menu.ui.json'),
  join(project.root, 'menu.ui.json'),
);
const manifest = JSON.parse(
  // Use the same authored program for both scene lifecycle checks.
  readFileSync(join(project.root, 'scripts/runtime.json'), 'utf8'),
);
manifest.ui = { version: 'native-ui-catalog/1', source: 'ui-catalog.json' };
writeFileSync(
  join(project.root, 'scripts/runtime.json'),
  JSON.stringify(manifest),
);
writeFileSync(
  join(project.root, 'ui-catalog.json'),
  JSON.stringify({
    version: 'native-ui-catalog/1',
    documents: [{ id: 'ui:menu', source: 'menu.ui.json' }],
  }),
);
const scene = JSON.parse(
  readFileSync(join(project.root, manifest.scene), 'utf8'),
);
scene.id = 'fixture:second';
writeFileSync(
  join(project.root, 'scenes/second.game.json'),
  JSON.stringify(scene),
);
writeFileSync(
  join(project.root, 'scripts/second.json'),
  JSON.stringify({ ...manifest, scene: 'scenes/second.game.json' }),
);
writeFileSync(
  join(project.root, 'scripts/scenes.json'),
  JSON.stringify({
    version: 'native-scene-catalog/1',
    scenes: {
      'fixture:second': { manifest: 'scripts/second.json' },
      'fixture:invalid': { manifest: 'scripts/missing.json' },
    },
  }),
);
const owner = new NativeUiSessionOwner(
  project.root,
  resolve('target/debug/ui-runtime.exe'),
);
const summary = () => owner.summary;
const runtime = new NativeStudioRuntime(
  project.root,
  resolve('target/debug/game-runtime.exe'),
  () => {},
);
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
try {
  const first = await owner.open('menu.ui.json', [1280, 720]);
  const next = await owner.open('menu.ui.json', [1280, 720]);
  assert.notEqual(first.token, next.token);
  for (const operation of [
    owner.snapshot(first.token),
    owner.patch(first.token, 'menu:start', { visible: false }),
    owner.input(first.token, { type: 'blur' }),
    owner.resize(first.token, [800, 600]),
    owner.closeToken(first.token),
  ])
    await assert.rejects(operation, { code: 'NATIVE_UI_SESSION_STALE' });
  assert.equal((await owner.snapshot(next.token)).nodes.length, 4);
  cases.push('replacement-stale-requests-cannot-touch-new-ui');
  const opening = owner.open('menu.ui.json', [1280, 720]);
  const canceled = assert.rejects(opening);
  await owner.close();
  await canceled;
  assert.equal(summary(), undefined);
  const a = owner.open('menu.ui.json', [1280, 720]);
  const rejected = assert.rejects(a);
  const b = owner.open('menu.ui.json', [1920, 1080]);
  await rejected;
  const latest = await b;
  assert.equal(summary()?.token, latest.token);
  await owner.close();
  assert.equal(summary(), undefined);
  cases.push('cancel-pending-and-latest-concurrent-open');
  await assert.rejects(runtime.openUi('menu.ui.json', [1280, 720]), {
    code: 'WORKSPACE_RUNTIME_NOT_STARTED',
  });
  await runtime.execute('runtime.start', { ticks: 1, continuous: false });
  const ui = await runtime.openUi('menu.ui.json', [1280, 720]);
  assert.equal((await runtime.uiSnapshot(ui.token)).nodes.length, 4);
  await runtime.execute('runtime.restart', { ticks: 1, continuous: false });
  await assert.rejects(runtime.uiSnapshot(ui.token), {
    code: 'NATIVE_UI_SESSION_STALE',
  });
  const restarted = await runtime.openUi('menu.ui.json', [1280, 720]);
  await runtime.stop();
  await assert.rejects(runtime.uiInput(restarted.token, { type: 'blur' }), {
    code: 'NATIVE_UI_SESSION_STALE',
  });
  assert.equal(runtime.summary().status, 'stopped');
  cases.push('real-game-runtime-start-restart-stop-ui-ownership');
  await runtime.execute('runtime.start', { ticks: 1, continuous: false });
  const pendingUi = runtime.openUi('menu.ui.json', [1280, 720]);
  const canceledUi = assert.rejects(pendingUi);
  await runtime.stop();
  await canceledUi;
  assert.equal(runtime.summary().status, 'stopped');
  cases.push('game-stop-cancels-pending-ui-open');
  await runtime.execute('runtime.start', { ticks: 1, continuous: false });
  const sceneUi = await runtime.openUi('menu.ui.json', [1280, 720]);
  const checkpoint = runtime.summary();
  const switchArgs = {
    sessionId: checkpoint.sessionId,
    generation: checkpoint.generation,
    expectedTick: checkpoint.tick,
  };
  await runtime.execute('runtime.switch_scene', {
    ...switchArgs,
    sceneId: 'fixture:invalid',
  });
  assert.equal(runtime.summary().sessionId, checkpoint.sessionId);
  assert.equal((await runtime.uiSnapshot(sceneUi.token)).nodes.length, 4);
  await runtime.execute('runtime.switch_scene', {
    ...switchArgs,
    sceneId: 'fixture:second',
  });
  assert.notEqual(runtime.summary().sessionId, checkpoint.sessionId);
  assert.equal(runtime.summary().activeScene, 'scenes/second.game.json');
  await assert.rejects(runtime.uiSnapshot(sceneUi.token), {
    code: 'NATIVE_UI_SESSION_STALE',
  });
  const newSceneUi = await runtime.openUi('menu.ui.json', [1280, 720]);
  await assert.rejects(runtime.closeUi(sceneUi.token), {
    code: 'NATIVE_UI_SESSION_STALE',
  });
  assert.equal((await runtime.uiSnapshot(newSceneUi.token)).nodes.length, 4);
  cases.push('failed-scene-keeps-ui-successful-switch-retires-old-ui');
  await runtime.stop();
  await registry.executeAsync('runtime.start', { ticks: 1, continuous: false });
  const inputIdentity = registry.snapshot().runtime;
  const inputOwner = {
    projectRoot: project.root,
    sessionId: inputIdentity.sessionId!,
    generation: inputIdentity.generation!,
  };
  for (const expected of [
    { ...inputOwner, projectRoot: join(project.root, 'other') },
    { ...inputOwner, sessionId: 'session:stale' },
    { ...inputOwner, generation: inputOwner.generation + 1 },
  ])
    assert.throws(
      () =>
        registry.queueRuntimeInput(
          { action: 'input:move', value: 0, source: 'keyboard' },
          expected,
        ),
      { code: 'WORKSPACE_RUNTIME_INPUT_STALE' },
    );
  registry.queueRuntimeInput(
    { action: 'input:move', value: 0, source: 'keyboard' },
    inputOwner,
  );
  await registry.executeAsync('runtime.step_tick');
  cases.push(
    'renderer-input-scope-rejects-wrong-project-session-and-generation',
  );

  const opened = await registry.executeAsync('runtime.ui.open', {
    source: 'menu.ui.json',
    viewport: [1280, 720],
  });
  const token = (opened.data as { token: string }).token;
  assert.equal(typeof token, 'string');

  const initialUi = (await registry.executeNativeUi('runtime.ui.snapshot', {
    token,
  })) as {
    work: {
      parse_attempts: number;
      layout_attempts: number;
      patched_nodes: number;
    };
  };
  const patched = (await registry.executeNativeUi('runtime.ui.patch', {
    token,
    node: 'menu:title',
    fields: { text: '动态文本' },
  })) as {
    nodes: Array<{ id: string; text: string }>;
    visited: number;
    changed: string[];
    revision: number;
  };
  assert.equal(patched.visited, 1);
  assert.deepEqual(patched.changed, ['menu:title']);
  assert.equal(patched.nodes.length, 1);
  assert.equal(patched.nodes[0]?.text, '动态文本');
  const unchanged = (await registry.executeNativeUi('runtime.ui.patch', {
    token,
    node: 'menu:title',
    fields: { text: '动态文本' },
  })) as { nodes: unknown[]; visited: number; revision: number };
  assert.equal(unchanged.visited, 0);
  assert.deepEqual(unchanged.nodes, []);
  assert.equal(unchanged.revision, patched.revision);
  for (const fields of [
    {},
    { text: null },
    { visible: 1 },
    { enabled: 'false' },
    { text: 'x', extra: 1 },
    { text: '文'.repeat(22000) },
  ])
    await assert.rejects(
      registry.executeNativeUi('runtime.ui.patch', {
        token,
        node: 'menu:title',
        fields,
      }),
      { code: 'NATIVE_UI_COMMAND_ARGUMENT' },
    );
  await assert.rejects(
    registry.executeNativeUi('runtime.ui.patch', {
      token,
      node: 'missing',
      fields: { text: 'bad' },
    }),
  );
  const afterPatch = (await registry.executeNativeUi('runtime.ui.snapshot', {
    token,
  })) as typeof initialUi;
  assert.equal(afterPatch.work.parse_attempts, initialUi.work.parse_attempts);
  assert.equal(afterPatch.work.layout_attempts, initialUi.work.layout_attempts);
  assert.equal(afterPatch.work.patched_nodes, initialUi.work.patched_nodes + 1);
  await registry.executeNativeUi('runtime.ui.input', {
    token,
    event: { type: 'pointer_down', point: [180, 210] },
  });
  const hidden = (await registry.executeNativeUi('runtime.ui.patch', {
    token,
    node: 'menu:panel',
    fields: { visible: false },
  })) as { nodes: Array<{ visible: boolean }>; focus: string | null };
  assert.equal(hidden.nodes.length, 4);
  assert(hidden.nodes.every((n) => !n.visible));
  assert.equal(hidden.focus, null);
  const hiddenRelease = (await registry.executeNativeUi('runtime.ui.input', {
    token,
    event: { type: 'pointer_up', point: [180, 210] },
  })) as { routed: { activated: string | null } };
  assert.equal(hiddenRelease.routed.activated, null);
  await registry.executeNativeUi('runtime.ui.patch', {
    token,
    node: 'menu:panel',
    fields: { visible: true },
  });
  cases.push(
    'state-projection-local-noop-atomic-rejection-subtree-and-held-input',
  );
  for (const input of [
    { token, event: null },
    { token, event: { type: 'key_down', key: 'tab', shift: 'false' } },
    { token, event: { type: 'blur', extra: 1 } },
    { token, event: { type: 'wheel', point: [0, 0], delta: 1, unit: 3 } },
  ])
    await assert.rejects(registry.executeAsync('runtime.ui.input', input), {
      code: 'NATIVE_UI_COMMAND_ARGUMENT',
    });
  await assert.rejects(
    registry.executeAsync('runtime.ui.resize', {
      token,
      viewport: [-1, 720],
    }),
    { code: 'NATIVE_UI_COMMAND_ARGUMENT' },
  );
  const snapshot = await registry.executeAsync('runtime.ui.snapshot', {
    token,
  });
  assert.equal((snapshot.data as { nodes: unknown[] }).nodes.length, 4);
  await registry.executeAsync('runtime.ui.input', {
    token,
    event: { type: 'blur' },
  });
  await registry.executeAsync('runtime.ui.resize', {
    token,
    viewport: [800, 600],
  });
  const closed = await registry.executeAsync('runtime.ui.close', { token });
  assert.deepEqual(closed.data, { closed: true });
  await assert.rejects(
    registry.executeAsync('runtime.ui.snapshot', { token }),
    {
      code: 'NATIVE_UI_SESSION_STALE',
    },
  );
  cpSync(
    resolve('tests/fixtures/r10-ui-source/list.ui.json'),
    join(project.root, 'list.ui.json'),
  );
  const list = await registry.executeAsync('runtime.ui.open', {
    source: 'list.ui.json',
    viewport: [1280, 720],
  });
  const listToken = (list.data as { token: string }).token;
  const scroll = await registry.executeAsync('runtime.ui.scroll', {
    token: listToken,
    node: 'list:root',
    offset: 3800,
  });
  const projected = scroll.data as { changed: boolean; nodes: unknown[] };
  assert.equal(projected.changed, true);
  assert.equal(projected.nodes.length, 101);
  await registry.executeAsync('runtime.stop');
  await assert.rejects(
    registry.executeAsync('runtime.ui.snapshot', { token: listToken }),
    {
      code: 'NATIVE_UI_SESSION_STALE',
    },
  );
  cases.push(
    'workspace-command-ui-open-input-resize-close-and-strict-validation',
  );
  const mcp = nativeMcpClient(project.root);
  try {
    const discovery = await mcp.listTools();
    assert.deepEqual(
      discovery.tools.filter((t) => t.name.startsWith('runtime.ui.')),
      NATIVE_UI_TOOLS,
    );
    await mcp.call('runtime.step_tick', {});
    const documents = await mcp.call<{ documents: Array<{ id: string }> }>(
      'runtime.ui.documents',
      {},
    );
    assert.equal(documents.documents[0]?.id, 'ui:menu');
    const ui = await mcp.call<{ token: string }>('runtime.ui.open_document', {
      id: 'ui:menu',
      viewport: [1280, 720],
    });
    const token = ui.token;
    const malformed = await mcp.call<{ code: string }>(
      'runtime.ui.input',
      { token, event: { type: 'blur', extra: true } },
      true,
    );
    assert.equal(malformed.code, 'NATIVE_UI_COMMAND_ARGUMENT');
    const frame = await mcp.call<{ nodes: unknown[] }>('runtime.ui.snapshot', {
      token,
    });
    assert.equal(frame.nodes.length, 4);
    await mcp.call('runtime.ui.input', {
      token,
      event: { type: 'key_down', key: 'tab', shift: false },
    });
    await mcp.call('runtime.ui.input', {
      token,
      event: { type: 'key_up', key: 'tab' },
    });
    await mcp.call('runtime.ui.input', {
      token,
      event: { type: 'key_down', key: 'enter', shift: false },
    });
    const activation = await mcp.call<{ routed: { activated: string } }>(
      'runtime.ui.input',
      { token, event: { type: 'key_up', key: 'enter' } },
    );
    assert.equal(activation.routed.activated, 'menu:start');
    const patch = await mcp.call<{
      nodes: Array<{ text: string }>;
      visited: number;
    }>('runtime.ui.patch', {
      token,
      node: 'menu:title',
      fields: { text: 'MCP 更新' },
    });
    assert.equal(patch.visited, 1);
    assert.equal(patch.nodes.length, 1);
    assert.equal(patch.nodes[0]?.text, 'MCP 更新');
    await mcp.call('runtime.ui.resize', { token, viewport: [800, 600] });
    await mcp.call('runtime.ui.close', { token });
    const stale = await mcp.call<{ code: string }>(
      'runtime.ui.snapshot',
      { token },
      true,
    );
    assert.equal(stale.code, 'NATIVE_UI_SESSION_STALE');
    const list = await mcp.call<{ token: string }>('runtime.ui.open', {
      source: 'list.ui.json',
      viewport: [1280, 720],
    });
    const scroll = await mcp.call<{ changed: boolean; nodes: unknown[] }>(
      'runtime.ui.scroll',
      { token: list.token, node: 'list:root', offset: 3800 },
    );
    assert.equal(scroll.changed, true);
    assert.equal(scroll.nodes.length, 101);
    await mcp.call('runtime.stop', {});
    const stopped = await mcp.call<{ code: string }>(
      'runtime.ui.snapshot',
      { token: list.token },
      true,
    );
    assert.equal(stopped.code, 'NATIVE_UI_SESSION_STALE');
    cases.push('real-mcp-discovery-ui-activation-scroll-validation-and-stop');
  } finally {
    await mcp.close();
  }
  await registry.executeAsync('runtime.start', { ticks: 1, continuous: false });
  const originalSnapshot = registry.snapshot.bind(registry);
  let snapshotCalls = 0,
    bridgeCalls = 0,
    current = true;
  registry.snapshot = () => {
    snapshotCalls++;
    throw Error('UI must not build a workspace snapshot');
  };
  try {
    const invoke = (
      root: string,
      command: string,
      input: Record<string, unknown>,
    ) => {
      bridgeCalls++;
      return commandResult(() =>
        dispatchNativeUi(
          registry,
          project.root,
          root,
          command,
          input,
          () => current,
        ),
      );
    };
    const opened = (await registry.executeNativeUi('runtime.ui.open', {
      source: 'menu.ui.json',
      viewport: [1280, 720],
    })) as { token: string };
    const port = nativeUiCommandPort(invoke, project.root, opened.token);
    assert.equal((await port.snapshot()).nodes instanceof Array, true);
    await port.input({ type: 'blur' });
    await port.resize([800, 600]);
    await port.close();
    const callsAtClose = bridgeCalls;
    await port.close();
    await assert.rejects(port.input({ type: 'blur' }), /NATIVE_UI_VIEW_CLOSED/);
    assert.equal(bridgeCalls, callsAtClose);
    const replacement = (await registry.executeNativeUi('runtime.ui.open', {
      source: 'menu.ui.json',
      viewport: [1280, 720],
    })) as { token: string };
    await port.close();
    assert.equal(
      (
        (await registry.executeNativeUi('runtime.ui.snapshot', {
          token: replacement.token,
        })) as { nodes: unknown[] }
      ).nodes.length,
      4,
    );
    current = false;
    await assert.rejects(
      dispatchNativeUi(
        registry,
        project.root,
        project.root,
        'runtime.ui.close',
        { token: replacement.token },
        () => current,
      ),
      { code: 'WORKSPACE_CHANGED' },
    );
    assert.equal(snapshotCalls, 0);
    cases.push(
      'lightweight-renderer-port-no-workspace-snapshots-and-no-dispatch-after-close',
    );
  } finally {
    registry.snapshot = originalSnapshot;
  }
  let release!: () => void;
  let stillCurrent = true;
  const pending = dispatchNativeUi(
    {
      executeNativeUi: () =>
        new Promise<void>((r) => {
          release = r;
        }),
    },
    project.root,
    project.root,
    'runtime.ui.snapshot',
    {},
    () => stillCurrent,
  );
  stillCurrent = false;
  release();
  await assert.rejects(pending, { code: 'WORKSPACE_CHANGED' });
  cases.push('bridge-rejects-result-after-workspace-replacement');
  await runtime.execute('runtime.start', { ticks: 1, continuous: false });
  const catalog = (await runtime.execute('runtime.ui.documents', {})) as {
    documents: Array<{ id: string; sha256: string }>;
  };
  assert.equal(catalog.documents[0]?.id, 'ui:menu');
  catalog.documents[0]!.id = 'ui:mutated';
  await assert.rejects(
    runtime.execute('runtime.ui.open_document', {
      id: 'ui:mutated',
      viewport: [1280, 720],
    }),
    { code: 'NATIVE_UI_DOCUMENT_UNKNOWN' },
  );
  const selected = (await runtime.execute('runtime.ui.open_document', {
    id: 'ui:menu',
    viewport: [1280, 720],
  })) as { token: string };
  assert.equal((await runtime.uiSnapshot(selected.token)).nodes.length, 4);
  const originalUi = readFileSync(join(project.root, 'menu.ui.json'), 'utf8');
  writeFileSync(join(project.root, 'menu.ui.json'), originalUi + '\n');
  await assert.rejects(
    runtime.execute('runtime.ui.open_document', {
      id: 'ui:menu',
      viewport: [1280, 720],
    }),
    { code: 'NATIVE_UI_SOURCE_CHANGED' },
  );
  await runtime.execute('runtime.restart', { ticks: 1, continuous: false });
  const refreshed = (await runtime.execute('runtime.ui.open_document', {
    id: 'ui:menu',
    viewport: [1280, 720],
  })) as { token: string };
  assert.equal((await runtime.uiSnapshot(refreshed.token)).nodes.length, 4);
  cases.push('session-catalog-id-opening-source-revision-and-restart');
  assert.deepEqual(hashes(), before);
} catch (error) {
  failure = error instanceof Error ? error.stack : String(error);
} finally {
  await registry.executeAsync('runtime.stop');
  registry.dispose();
  await owner.close();
  await runtime.stop();
}
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      status: failure ? 'FAIL' : 'PASS',
      cases,
      error: failure,
      before,
      after: hashes(),
      qualification: 'NOT_RUN',
      rendererIntegration: false,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({ status: failure ? 'FAIL' : 'PASS', out, error: failure }),
);
if (failure) process.exitCode = 1;
