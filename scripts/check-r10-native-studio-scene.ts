import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import type { RuntimeSessionSummary } from '../studio/workspace/workspace-types.ts';
import type { NativeSceneTransition } from '../studio/workspace/scene-session-service.ts';
import { nativeMcpClient } from './r10/native-mcp-client.ts';

const base = resolve('artifacts/r10-native-studio-scene-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Scene transition',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-render-2d'), project.root, {
  recursive: true,
});
const manifest = JSON.parse(
  readFileSync(join(project.root, 'scripts/runtime.json'), 'utf8'),
);
const scene = JSON.parse(
  readFileSync(join(project.root, manifest.scene), 'utf8'),
);
scene.id = 'fixture:second';
scene.name = 'Second';
scene.objects[1].components[0].data.position.x = 100;
writeFileSync(
  join(project.root, 'scenes/second.game.json'),
  JSON.stringify(scene),
);
writeFileSync(
  join(project.root, 'scripts/second.json'),
  JSON.stringify({ ...manifest, scene: 'scenes/second.game.json', seed: 123 }),
);
writeFileSync(
  join(project.root, 'scripts/scenes.json'),
  JSON.stringify({
    version: 'native-scene-catalog/1',
    scenes: {
      'fixture:first': { manifest: 'scripts/runtime.json' },
      'fixture:second': { manifest: 'scripts/second.json' },
      'fixture:invalid': { manifest: 'scripts/missing.json' },
    },
  }),
);
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
const mcp = nativeMcpClient(project.root);
type Result = {
  transition: NativeSceneTransition;
  summary: RuntimeSessionSummary;
};
type Trace = {
  hostPid: number;
  pendingInputs: number;
  inputAudit: { counters: unknown };
  restoreInputs: { cancelled: unknown[]; synchronized: unknown[] };
};
const args = (s: RuntimeSessionSummary) => ({
  sessionId: s.sessionId,
  generation: s.generation,
  expectedTick: s.tick,
});
const paths = [
  'studio/workspace/runtime-control-service.ts',
  'studio/compiler/native-scene-catalog.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/workspace/studio-command-registry.ts',
  'studio/server/engine-mcp-server.ts',
  'scripts/check-r10-native-studio-scene.ts',
  'docs/testing/R10-NATIVE-STUDIO-SCENE-v1.json',
  'schemas/native-scene-catalog.schema.json',
  'target/debug/game-runtime.exe',
  ...[
    'scripts/runtime.json',
    'scripts/scenes.json',
    'scripts/second.json',
    'scripts/movement.ts',
    'scenes/main.game.json',
    'scenes/second.game.json',
    'capabilities/native-components.json',
  ].map((p) => join(project.root, p)),
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const evidence: unknown[] = [];
try {
  for (const mode of ['registry', 'mcp'] as const) {
    const call = async <T>(
      name: string,
      input: Record<string, unknown> = {},
    ): Promise<T> =>
      mode === 'registry'
        ? ((await registry.executeAsync(name, input)).data as T)
        : mcp.call<T>(name, input);
    await call('runtime.step_tick');
    const initial =
      mode === 'registry'
        ? registry.snapshot().runtime
        : await mcp.call<RuntimeSessionSummary>('runtime.read_state', {});
    assert.equal(initial.status, 'paused');
    assert.equal(initial.tick, 1);
    const oldTrace = await call<Trace>('runtime.read_trace');
    await call('runtime.input', {
      action: 'input:move',
      value: 3,
      source: 'keyboard',
    });
    await call('runtime.input', {
      action: 'input:move',
      value: 99,
      source: 'automation',
      tick: 9,
    });
    const failures: Result[] = [];
    for (const sceneId of ['fixture:missing', 'fixture:invalid']) {
      const failed = await call<Result>('runtime.switch_scene', {
        ...args(initial),
        sceneId,
      });
      assert.equal(failed.transition.status, 'failed');
      assert.equal(failed.summary.sessionId, initial.sessionId);
      assert.equal(failed.summary.generation, initial.generation);
      assert.deepEqual(
        failed.summary.renderSnapshot?.payload,
        initial.renderSnapshot?.payload,
      );
      assert.equal((await call<Trace>('runtime.read_trace')).pendingInputs, 2);
      failures.push(failed);
    }
    const switched = await call<Result>('runtime.switch_scene', {
      ...args(initial),
      sceneId: 'fixture:second',
    });
    assert.equal(switched.transition.status, 'switched');
    assert.equal(switched.summary.status, 'paused');
    assert.equal(switched.summary.tick, 0);
    assert.equal(switched.summary.generation, initial.generation! + 1);
    assert.notEqual(switched.summary.sessionId, initial.sessionId);
    assert.equal(switched.summary.activeScene, 'scenes/second.game.json');
    const drawable = switched.summary.renderSnapshot!.payload.drawables.find(
      (d) => d.objectId === 'fixture:actor',
    );
    assert.deepEqual(drawable?.transform2d?.position, [100, 0]);
    assert.throws(() => process.kill(oldTrace.hostPid, 0));
    const trace = await call<Trace>('runtime.read_trace');
    assert.equal(trace.pendingInputs, 1);
    assert.equal(trace.restoreInputs.cancelled.length, 2);
    assert.equal(trace.restoreInputs.synchronized.length, 1);
    if (mode === 'registry') {
      await assert.rejects(
        call('runtime.switch_scene', {
          ...args(initial),
          sceneId: 'fixture:first',
        }),
        { code: 'RUNTIME_CHECKPOINT_CONFLICT' },
      );
      await assert.rejects(
        call('runtime.advance_ticks', { ...args(initial), ticks: 1 }),
        { code: 'RUNTIME_CHECKPOINT_CONFLICT' },
      );
    } else {
      await mcp.call(
        'runtime.switch_scene',
        { ...args(initial), sceneId: 'fixture:first' },
        true,
      );
      await mcp.call(
        'runtime.advance_ticks',
        { ...args(initial), ticks: 1 },
        true,
      );
    }
    await call('runtime.advance_ticks', {
      ...args(switched.summary),
      ticks: 1,
    });
    const after =
      mode === 'registry'
        ? registry.snapshot().runtime
        : await mcp.call<RuntimeSessionSummary>('runtime.read_state', {});
    assert.deepEqual(
      after.renderSnapshot!.payload.drawables.find(
        (d) => d.objectId === 'fixture:actor',
      )?.transform2d?.position,
      [103, 0],
    );
    await call('runtime.restart', { ticks: 1 });
    await call('runtime.pause');
    const restarted =
      mode === 'registry'
        ? registry.snapshot().runtime
        : await mcp.call<RuntimeSessionSummary>('runtime.read_state', {});
    assert.equal(restarted.activeScene, 'scenes/second.game.json');
    assert.deepEqual(
      restarted.renderSnapshot!.payload.drawables.find(
        (d) => d.objectId === 'fixture:actor',
      )?.transform2d?.position,
      [100, 0],
    );
    evidence.push({ mode, failures, switched, trace, after, restarted });
    await call('runtime.stop');
  }
  const [manual, ai] = evidence as Array<{
    switched: Result;
    after: RuntimeSessionSummary;
  }>;
  assert.deepEqual(
    manual!.switched.summary.renderSnapshot!.payload,
    ai!.switched.summary.renderSnapshot!.payload,
  );
  assert.deepEqual(
    manual!.after.renderSnapshot!.payload,
    ai!.after.renderSnapshot!.payload,
  );
  await registry.executeAsync('runtime.step_tick');
  const beforeStop = registry.snapshot().runtime;
  const pending = registry.executeAsync('runtime.switch_scene', {
    ...args(beforeStop),
    sceneId: 'fixture:second',
  });
  await registry.executeAsync('runtime.stop');
  const stopped = (await pending).data as Result;
  assert.equal(stopped.transition.status, 'cancelled');
  assert.equal(registry.snapshot().runtime.status, 'stopped');
  assert.equal(registry.snapshot().runtime.renderSnapshot, undefined);
  const hashesVerified = paths.every((p) => hash(p) === hashes[p]);
  assert(hashesVerified);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        hashes,
        hashesVerified,
        evidence,
        stopped,
      },
      null,
      2,
    ),
  );
  console.log('PASS Studio/MCP scene transitions', output);
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    JSON.stringify(
      { status: 'FAIL', error: String(error), evidence, hashes },
      null,
      2,
    ),
  );
  throw error;
} finally {
  registry.dispose();
  await mcp.close();
  await NativeSessionHost.shutdownIdleWorkers();
}
