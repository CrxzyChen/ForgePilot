import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeStudioRuntime } from '../../studio/workspace/runtime-control-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { buildModelResourcePreview } from '../../studio/model/model-resource-preview.ts';
import { startAnimationResourcePreview } from '../../studio/model/model-import-preview-executor.ts';
import { verifyModelQueryReceipt } from '../../studio/model/model-query-receipt.ts';

const out = resolve(process.argv[2]!);
mkdirSync(out, { recursive: true });
const reference = resolve(
  'artifacts/r10-native-animation-projection-v1/run-bvpv1z9z/inputs',
);
const fixture = JSON.parse(
  readFileSync(join(reference, 'fixture.json'), 'utf8'),
);
const rows = [];
try {
  for (const materials of [1, 4, 8]) {
    const root = join(out, `materials-${materials}`);
    cpSync(join(reference, `materials-${materials}`), root, {
      recursive: true,
    });
    const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
    const put = (p: string, value: unknown) => {
      mkdirSync(join(root, p, '..'), { recursive: true });
      writeFileSync(join(root, p), JSON.stringify(value));
    };
    put('settings/project.json', { tickRate: 60 });
    put('input/actions.json', { actions: [] });
    const entry = read('scripts/runtime.json');
    put('scripts/secondary.json', entry);
    const scene = read(entry.scene);
    put('scenes/entry.game.json', {
      ...scene,
      id: 'scene:entry',
      objects: scene.objects.filter((o: any) => o.id === 'camera:main'),
    });
    delete entry.animation;
    delete entry.resource_catalog;
    entry.scene = 'scenes/entry.game.json';
    entry.modules = [];
    entry.systems = [];
    put('scripts/runtime.json', entry);
    put('scripts/scenes.json', {
      version: 'native-scene-catalog/1',
      scenes: {
        'scene:entry': { manifest: 'scripts/runtime.json' },
        'scene:secondary': { manifest: 'scripts/secondary.json' },
      },
    });
    prepareNativePlayerPackage(
      root,
      {
        id: 'fixture:animation-switch',
        name: 'Animation switch',
        version: '0.1.0',
      },
      entry.scene,
      '0.4.0-preview.1',
    );
    const runtime = new NativeStudioRuntime(
      root,
      resolve('target/debug/game-runtime.exe'),
      () => {},
    );
    const frames = fixture.cases.find(
      (c: any) => c.materials === materials,
    ).frames;
    const compare = (tick: number) => {
      const current = runtime.summary();
      assert.equal(current.tick, tick);
      assert.equal(current.status, 'paused');
      assert.deepEqual(
        current.renderSnapshot?.payload,
        frames.find((f: any) => f.tick === tick).snapshot.payload,
      );
    };
    const selection = (sceneId: string) => {
      const s = runtime.summary();
      return {
        sceneId,
        sessionId: s.sessionId,
        generation: s.generation,
        expectedTick: s.tick,
      };
    };
    try {
      await runtime.execute('runtime.start', { ticks: 1, continuous: false });
      const entryPayload = runtime.summary().renderSnapshot?.payload;
      assert.equal((entryPayload as any).drawables.length, 0);
      const request = selection('scene:secondary');
      const switched: any = await runtime.execute(
        'runtime.switch_scene',
        request,
      );
      assert.equal(switched.transition.status, 'switched');
      compare(0);
      await assert.rejects(
        runtime.execute('runtime.switch_scene', request),
        /identity conflict/,
      );
      const draws: any[] = (runtime.summary().renderSnapshot?.payload as any)
        .drawables;
      const unique = [...new Map(draws.map((d) => [d.asset.id, d])).values()];
      assert.equal(unique.length, materials);
      for (const draw of unique) {
        const input = {
          kind: 'animation-resource-preview' as const,
          projectRoot: root,
          resourceId: draw.asset.id,
          expectedArtifactHash: draw.asset.derivedHash ?? draw.asset.sourceHash,
          expectedSourceHash: draw.animation.sourceHash,
          binding: draw.animation,
          requestId: 'switched_preview',
          inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
        };
        const model = buildModelResourcePreview({
          ...input,
          kind: 'resource-preview',
        });
        assert.equal(model.artifactHash, input.expectedArtifactHash);
        const preview = await startAnimationResourcePreview(input).result;
        await verifyModelQueryReceipt(root, preview.guards);
        assert(preview.parts.some((p) => p.vertexCount > 0));
        assert(preview.guards.some((g) => g.path === 'scripts/secondary.json'));
      }
      for (let tick = 1; tick <= 20; tick++) {
        await runtime.execute('runtime.step_tick', {});
        if ([3, 4, 20].includes(tick)) compare(tick);
      }
      const before = runtime.summary();
      const failed: any = await runtime.execute(
        'runtime.switch_scene',
        selection('scene:missing'),
      );
      assert.equal(failed.transition.status, 'failed');
      assert.equal(runtime.summary().sessionId, before.sessionId);
      assert.equal(runtime.summary().generation, before.generation);
      compare(20);
      await runtime.execute('runtime.restart', { ticks: 3, continuous: false });
      compare(3);
      const returned: any = await runtime.execute(
        'runtime.switch_scene',
        selection('scene:entry'),
      );
      assert.equal(returned.transition.status, 'switched');
      assert.deepEqual(runtime.summary().renderSnapshot?.payload, entryPayload);
      await runtime.execute('runtime.step_tick', {});
      assert.deepEqual(runtime.summary().renderSnapshot?.payload, entryPayload);
      rows.push({
        materials,
        resourcePreviews: unique.length,
        comparedTicks: [0, 3, 4, 20],
        restart: true,
        returnSwitch: true,
      });
    } finally {
      await runtime.stop();
    }
  }
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
}
writeFileSync(
  join(out, 'checks.json'),
  JSON.stringify({ status: 'PASS', rows }, null, 2),
);
console.log(
  'PASS admitted native animation scene switching and preview delivery',
);
