import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { NativeStudioRuntime } from '../../studio/workspace/runtime-control-service.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';

const output = resolve(process.argv[2]!);
const mixed = process.argv.includes('--mixed');
mkdirSync(output, { recursive: true });
const binary = resolve('target/debug/game-runtime.exe'),
  cases = [];
const hash = (v: string | Buffer) =>
  createHash('sha256').update(v).digest('hex');
for (const materials of [1, 4, 8]) {
  const root = join(output, `materials-${materials}`);
  cpSync(
    `artifacts/r10-animation-playback-input-v1/materials-${materials}`,
    root,
    { recursive: true },
  );
  const put = (p: string, v: unknown) => {
    mkdirSync(join(root, p, '..'), { recursive: true });
    writeFileSync(join(root, p), JSON.stringify(v));
  };
  const reference = JSON.parse(readFileSync(join(root, 'tick-0.json'), 'utf8'));
  const source = JSON.parse(
    readFileSync(join(root, 'animations/source.animation.json'), 'utf8'),
  );
  const assets = source.skins.map((skin: any, i: number) => {
    skin.meshResourceId = `mesh:native-part${i}`;
    return {
      ...reference.payload.drawables.find(
        (d: any) => d.animation.skinId === skin.id,
      ).asset,
      id: skin.meshResourceId,
    };
  });
  put('animations/source.animation.json', source);
  const sourceHash = hash(
    readFileSync(join(root, 'animations/source.animation.json')),
  );
  const transform = (position: number[]) => ({
    id: 'instance:t',
    type: 'core:transform3d',
    enabled: true,
    data: {
      position: { x: position[0], y: position[1], z: position[2] },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    },
  });
  const objects: any[] = [];
  const object = (id: string, components: unknown[]) => ({
    id,
    name: id,
    enabled: true,
    visible: true,
    parentId: null,
    order: objects.length,
    components,
  });
  objects.push(
    object('camera:main', [
      transform([0, 0, 6]),
      {
        id: 'instance:camera',
        type: 'render:camera3d',
        enabled: true,
        data: {
          fieldOfView: 60,
          near: 0.1,
          far: 100,
          primary: true,
          clearColor: '#080d13',
        },
      },
    ]),
  );
  const bindings = [],
    skins = [];
  for (const actor of [0, 1]) {
    const state = structuredClone(
      reference.payload.drawables.find(
        (d: any) => d.objectId === `actor:${actor}`,
      ).animation.state,
    );
    const { speed, ...flat } = state;
    objects.push(
      object(`actor:${actor}`, [
        transform([0, 0, 0]),
        {
          id: 'instance:clock',
          type: 'animation:clock',
          enabled: true,
          data: {
            ...flat,
            speedNumerator: speed.numerator,
            speedDenominator: speed.denominator,
          },
        },
      ]),
    );
    bindings.push({
      id: state.instanceId,
      key: { object: `actor:${actor}`, component: 'instance:clock' },
      animation: source.animationId,
    });
    for (let part = 0; part < materials; part++) {
      const id = `mesh:a${actor}-p${part}`;
      objects.push(
        object(id, [
          transform([actor === 0 ? -1.25 : 1.25, 0, 0]),
          {
            id: 'instance:mesh',
            type: 'render:mesh3d',
            enabled: true,
            data: { primitive: 'cube', mesh: assets[part].id, material: '' },
          },
          {
            id: 'instance:material',
            type: 'render:material',
            enabled: true,
            data: { color: '#ffffff', roughness: 0.7, texture: '' },
          },
        ]),
      );
      skins.push({
        object: id,
        component: 'instance:skin',
        instance: state.instanceId,
        sourcePath: 'animations/source.animation.json',
        sourceHash,
        skinId: source.skins[part].id,
      });
    }
  }
  if (mixed) {
    objects[0].components.push(
      {
        id: 'instance:t2',
        type: 'core:transform2d',
        enabled: true,
        data: { position: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } },
      },
      {
        id: 'instance:camera2',
        type: 'render:camera2d',
        enabled: true,
        data: { primary: true, zoom: 1, clearColor: '#080d13' },
      },
      {
        id: 'instance:overlay',
        type: 'render:shape2d',
        enabled: true,
        data: {
          shape: 'rectangle',
          size: { x: 2, y: 0.1 },
          color: '#ff00ff',
          layer: -2000,
        },
      },
    );
  }
  put('scenes/native.game.json', {
    schemaVersion: '2.0.0-alpha.1',
    id: 'scene:native-animation',
    name: 'Native animation',
    space: mixed ? 'mixed' : '3d',
    objects,
  });
  put('project.aigame.json', {
    schemaVersion: '1.0.0',
    id: 'fixture:animation-projection',
    name: 'Native animation projection',
    engine: { version: '0.2.0-alpha.1', projectFormat: '1.0.0' },
    entry: { scene: 'scenes/native.game.json' },
    templates: [{ id: 'core:runtime-3d', version: '1.0.0' }],
    targets: ['windows-x86_64'],
    defaultTarget: 'windows-x86_64',
    capabilities: ['3d'],
    paths: {
      assets: 'assets',
      scenes: 'scenes',
      tests: 'tests',
      replays: 'replays',
    },
  });
  put('animations/clocks.json', {
    version: 'native-animation-clocks/1',
    catalog: [
      {
        id: source.animationId,
        ticks_per_second: source.ticksPerSecond,
        clips: source.clips.map((c: any) => ({
          id: c.id,
          duration_ticks: c.durationTicks,
        })),
      },
    ],
    bindings,
  });
  put('animations/skins.json', {
    version: 'native-animation-skins/1',
    bindings: skins,
  });
  put('assets/native-resources.json', {
    version: 'native-resource-catalog/1',
    resources: assets,
  });
  put('capabilities/native-components.json', {
    schemaVersion: '2.0.0-alpha.1',
    components: [],
  });
  put('scripts/runtime.json', {
    version: mixed ? 'game-project/8' : 'game-project/7',
    scene: 'scenes/native.game.json',
    registry: 'capabilities/native-components.json',
    seed: 7,
    input_actions: {},
    builtin_components: [
      'core:transform3d',
      'render:camera3d',
      'render:mesh3d',
      'render:material',
      ...(mixed
        ? ['core:transform2d', 'render:camera2d', 'render:shape2d']
        : []),
    ],
    prefabs: [],
    resource_catalog: 'assets/native-resources.json',
    animation: {
      version: 'native-scene-animation/2',
      source: 'animations/clocks.json',
      skins: 'animations/skins.json',
    },
    modules: [{ id: 'fixture:control', source: 'scripts/control.ts' }],
    systems: [
      {
        id: 'fixture:control',
        module: 'fixture:control',
        export: 'control',
        writable: [bindings[0]!.key],
        object_namespace: null,
      },
    ],
  });
  writeFileSync(
    join(root, 'scripts/control.ts'),
    `export const control={onFixedUpdate(ctx){const instance='animation-instance:0';if(ctx.tick===2)ctx.controlAnimation({instance,control:{op:'pause'}});if(ctx.tick===4)ctx.controlAnimation({instance,control:{op:'resume'}});if(ctx.tick===6)ctx.controlAnimation({instance,control:{op:'seek',position_tick:25}});if(ctx.tick===8)ctx.controlAnimation({instance,control:{op:'speed',numerator:2,denominator:1}});}};`,
  );
  const definition = prepareNativeProjectDefinition(root);
  put('settings/project.json', { tickRate: 60 });
  put('input/actions.json', { actions: [] });
  const exported = prepareNativePlayerPackage(
    root,
    {
      id: 'fixture:animation-projection',
      name: 'Animation projection',
      version: '0.1.0',
    },
    'scenes/native.game.json',
    '0.4.0-preview.1',
  );
  assert.deepEqual(exported.payload.runtime.native.program, definition.command);
  assert.equal(
    definition.command.animation?.version,
    'native-animation-clocks/2',
  );
  const session = await NativeProjectSession.open(root, binary, {
    observe: true,
    render: true,
    componentObservation: 'presentation-components/2',
  });
  const store = new PlayerSaveStore(
    join(root, 'saves'),
    'fixture:animation-projection',
  );
  const frames: Array<{
    tick: number;
    snapshot: ReturnType<NativeProjectSession['renderSnapshot']>;
  }> = [];
  try {
    for (let tick = 0; tick <= 20; tick++) {
      if ([0, 3, 4, 20].includes(tick)) {
        assert.equal(session.renderDiagnostic, undefined);
        frames.push({ tick, snapshot: session.renderSnapshot(1, tick) });
      }
      if (tick === 5) {
        await session.savePersistent(store, 'state');
        await session.loadPersistent(store, 'state');
      }
      if (tick === 20) break;
      const before = session.renderWork.convertedObjects;
      const r = await session.advance([[]]);
      assert.equal(r.failure, null);
      assert.equal(
        session.renderWork.convertedObjects - before,
        [2, 4, 6, 8].includes(tick) ? materials : 0,
      );
    }
    cases.push({
      root,
      materials,
      bundle: {
        version: 'native-player/3',
        program: definition.command,
        resources: definition.resources,
      },
      scene: definition.scene,
      frames,
    });
  } finally {
    await session.close();
  }
  const worker = await NativeSessionHost.open(root, binary, {
    observe: true,
    render: true,
    componentObservation: 'presentation-components/2',
    persistence: {
      root: join(root, 'worker-saves'),
      gameId: 'fixture:animation-projection',
    },
  });
  try {
    for (let tick = 0; tick <= 20; tick++) {
      const frame = frames.find((f) => f.tick === tick);
      assert.equal(worker.renderDiagnostic, undefined);
      if (frame)
        assert.deepEqual(
          worker.renderSnapshot(1, tick)?.payload,
          frame.snapshot?.payload,
        );
      if (tick === 5) {
        await worker.savePersistent('state');
        await worker.loadPersistent('state');
      }
      if (tick === 20) break;
      const before = worker.renderWork.convertedObjects;
      assert.equal((await worker.advance([[]])).failure, null);
      assert.equal(
        worker.renderWork.convertedObjects - before,
        [2, 4, 6, 8].includes(tick) ? materials : 0,
      );
    }
  } finally {
    await worker.close();
  }
  const studio = new NativeStudioRuntime(root, binary, () => {});
  try {
    await studio.execute('runtime.start', { ticks: 1, continuous: false });
    for (let tick = 1; tick <= 20; tick++) {
      const summary = studio.summary();
      assert.equal(summary.tick, tick);
      assert.equal(summary.status, 'paused');
      assert.equal(
        summary.diagnostics?.some((d) => d.severity === 'error') ?? false,
        false,
      );
      const frame = frames.find((f) => f.tick === tick);
      if (frame)
        assert.deepEqual(
          summary.renderSnapshot?.payload,
          frame.snapshot?.payload,
        );
      if (tick < 20) await studio.execute('runtime.step_tick', {});
    }
    await studio.execute('runtime.restart', { ticks: 3, continuous: false });
    assert.deepEqual(
      studio.summary().renderSnapshot?.payload,
      frames.find((f) => f.tick === 3)?.snapshot?.payload,
    );
  } finally {
    await studio.stop();
  }
}
await NativeSessionHost.shutdownIdleWorkers();
writeFileSync(join(output, 'fixture.json'), JSON.stringify({ cases }));
console.log(
  JSON.stringify({
    status: 'PASS',
    fixture: join(output, 'fixture.json'),
    cases: cases.length,
  }),
);
