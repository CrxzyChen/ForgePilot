import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { validateNativeObjectObservation, type NativeObjectObservation } from '../studio/resource-validation/native-object-observation.ts';
import type { NativeObservationIdentity } from '../studio/resource-validation/native-component-observation.ts';

const base = resolve('artifacts/r10-native-object-observation-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/game-runtime.exe');
const ids = [
  'fixture:object-0',
  'fixture:object-1',
  'fixture:object-2',
  'fixture:object-511',
  'fixture:missing',
  'fixture:object-1',
  'fixture:object-3',
];
const guard = (v: NativeObservationIdentity) => ({
  session: v.session,
  revision: v.revision,
  tick: v.tick,
});
const paths = [
  'crates/engine-world/src/native_components.rs',
  'crates/engine-runtime/src/native_session.rs',
  'crates/engine-runtime/src/native_session/observation_tests.rs',
  'crates/engine-world/src/native_components/object_observation.rs',
  'crates/engine-runtime/src/native_session/object_observation.rs',
  'crates/engine-runtime/src/native_execution.rs',
  'crates/engine-runtime/src/bin/game-runtime.rs',
  'studio/resource-validation/native-object-observation.ts',
  'studio/presentation/native-object-projection.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'scripts/check-r10-native-object-observation.ts',
  'docs/testing/R10-NATIVE-OBJECT-OBSERVATION-v1.json',
  binary,
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const records = [];
try {
  for (const dimension of ['flat', '2d', '3d'] as const) {
    const root = join(output, dimension);
    const generated = createNativeAccessFixture(root);
    const scenePath = join(root, 'scenes/main.game.json');
    const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
    scene.space = dimension === '3d' ? '3d' : '2d';
    for (let i = 0; i < 3; i++) {
      scene.objects[i].parentId =
        dimension === 'flat' || i === 0 ? null : ids[i - 1];
      scene.objects[i].components.push({
        id: 'instance:transform',
        type: dimension === '3d' ? 'core:transform3d' : 'core:transform2d',
        enabled: true,
        data:
          dimension === '3d'
            ? {
                position: { x: 0, y: 0, z: i },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
              }
            : { position: { x: i, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } },
      });
    }
    if (dimension !== 'flat') scene.objects[3].parentId = ids[0];
    writeFileSync(scenePath, JSON.stringify(scene));
    const manifestPath = join(root, 'scripts/runtime.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.version =
      dimension === 'flat'
        ? 'game-project/3'
        : dimension === '3d'
          ? 'game-project/7'
          : 'game-project/5';
    manifest.builtin_components = [
      dimension === '3d' ? 'core:transform3d' : 'core:transform2d',
    ];
    if (dimension === 'flat') delete manifest.prefabs;
    manifest.systems[0].object_namespace = 'fixture';
    manifest.systems[0].writable.push({
      object: ids[0],
      component: 'instance:transform',
    });
    writeFileSync(manifestPath, JSON.stringify(manifest));
    writeFileSync(
      join(root, 'scripts/work.ts'),
      `export const update={onFixedUpdate(ctx){
   const id='fixture:object-0';
   if(ctx.tick===0)ctx.writeField(id,'instance:transform','/position/${dimension === '3d' ? 'z' : 'x'}',10);
   if(ctx.tick===1)ctx.writeObjectState(id,{...ctx.readObject(id).local,visible:false});
   if(ctx.tick===2)ctx.writeObjectState(id,{...ctx.readObject(id).local,enabled:false});
   if(ctx.tick===3){ctx.writeObjectState('fixture:object-1',{...ctx.readObject('fixture:object-1').local,parent:null});ctx.destroy(id);}
   if(ctx.tick===4){ctx.writeObjectState('fixture:object-1',{...ctx.readObject('fixture:object-1').local,name:'rolled back'});throw Error('injected');}
  }};`,
    );
    for (const path of generated)
      hashes[join(root, path)] = hash(join(root, path));
    for (const [run, mode] of Array.from(
      { length: 3 },
      () => ['direct', 'worker'] as const,
    )
      .flat()
      .entries()) {
      const session =
        mode === 'direct'
          ? await NativeProjectSession.open(root, binary, { observe: true })
          : await NativeSessionHost.open(root, binary, { observe: true });
      try {
        const observations: NativeObjectObservation[] = [];
        const verify = async () => {
          const observed = await session.observeObjectsNative(ids);
          assert.equal(observed.object_state_model, dimension !== 'flat');
          assert.equal(observed.transform3d_model, dimension === '3d');
          assert.equal(observed.objects[4]!.exists, false);
          for (const row of observed.objects)
            assert.deepEqual(
              row.presentation,
              await session.objectPresentation(row.object),
            );
          observations.push(structuredClone(observed));
          return observed;
        };
        const initial = await verify();
        const requested = [...ids];
        const pending = session.observeObjectsNative(requested, guard(initial));
        requested[0] = 'fixture:mutated';
        assert.deepEqual(await pending, initial);
        await assert.rejects(session.observeObjectsNative(['invalid']), {
          code: 'NATIVE_OBSERVATION_INPUT',
        });
        await assert.rejects(
          session.observeObjectsNative(Array(257).fill(ids[0])),
          { code: 'NATIVE_OBSERVATION_INPUT' },
        );
        assert.equal(
          (await session.observeObjectsNative(Array(256).fill(ids[0]))).objects
            .length,
          256,
        );
        if (dimension !== 'flat') {
          await session.advance([[]]);
          const moved = await verify();
          const translations = moved.objects
            .slice(0, 3)
            .map((row) =>
              dimension === '3d'
                ? row.presentation!.matrix3d![11]
                : row.presentation!.matrix[4],
            );
          assert.deepEqual(translations, [10, 11, 13]);
          const saved = await session.checkpoint();
          await session.advance([[]]);
          const hidden = await verify();
          assert(
            hidden.objects
              .slice(0, 3)
              .every((row) => !row.presentation!.metadata.effective.visible),
          );
          await session.advance([[]]);
          const disabled = await verify();
          assert(
            disabled.objects
              .slice(0, 3)
              .every((row) => !row.presentation!.metadata.effective.enabled),
          );
          await session.advance([[]]);
          const detached = await verify();
          assert.equal(detached.objects[0]!.exists, false);
          assert.equal(detached.objects[6]!.exists, false);
          assert.equal(
            detached.objects[1]!.presentation!.metadata.local.parent,
            null,
          );
          assert.equal(
            detached.objects[1]!.presentation!.metadata.effective.enabled,
            true,
          );
          assert.equal(
            dimension === '3d'
              ? detached.objects[2]!.presentation!.matrix3d![11]
              : detached.objects[2]!.presentation!.matrix[4],
            3,
          );
          assert((await session.advance([[]])).failure);
          const failed = await verify();
          assert.equal(failed.failed, true);
          assert.deepEqual(failed.objects, detached.objects);
          const old = guard(failed);
          await session.restore(saved);
          await assert.rejects(session.observeObjectsNative(ids, old), {
            code: 'NATIVE_OBSERVATION_CONFLICT',
          });
          const restored = await verify();
          assert.notEqual(restored.session, old.session);
          assert.deepEqual(restored.objects, moved.objects);
          restored.objects[0]!.presentation!.metadata.local.name =
            'caller mutation';
          assert.deepEqual(
            (await session.observeObjectsNative(ids)).objects,
            moved.objects,
          );
          const { failed: _failed, ...wire } = moved;
          for (const change of ['matrix', 'metadata', 'flag']) {
            const malformed = structuredClone(wire);
            if (change === 'matrix')
              malformed.objects[0]!.presentation!.matrix[0] = NaN;
            if (change === 'metadata')
              malformed.objects[0]!.presentation!.metadata.local.parent =
                ids[0]!;
            if (change === 'flag') malformed.object_state_model = false;
            assert.throws(
              () =>
                validateNativeObjectObservation(
                  malformed,
                  ids,
                  guard(moved),
                  false,
                ),
              { code: 'NATIVE_OBSERVATION_RESPONSE' },
            );
          }
        }
        records.push({
          dimension,
          mode,
          repetition: Math.floor(run / 2),
          observations,
        });
      } finally {
        await session.close();
      }
    }
  }
  const root = join(output, '2d');
  const client = new NativeRuntimeClient({
    executable: binary,
    projectRoot: root,
  });
  const isolated = await NativeProjectSession.open(root, binary, {
    observe: false,
    client,
  });
  assert.equal(
    (await isolated.observeObjectsNative(ids)).objects[0]!.exists,
    true,
  );
  assert.equal(isolated.observationWork, null);
  const request = client.request.bind(client);
  client.request = async function <T>(
    command: unknown,
    ...args: Parameters<typeof request> extends [unknown, ...infer R]
      ? R
      : never
  ): Promise<T> {
    const result = await request<T>(command, ...args);
    if ((command as { op: string }).op === 'observe_objects')
      (result as { tick: number }).tick++;
    return result;
  };
  await assert.rejects(isolated.observeObjectsNative(ids), {
    code: 'NATIVE_OBSERVATION_RESPONSE',
  });
  await client.closed;
  await isolated.close();
  assert.equal(isolated.transportResidency.childProcesses, 0);
  assert(Object.entries(hashes).every(([p, h]) => hash(p) === h));
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        scope:
          'Explicit bounded object observation, flat/2D/3D and direct/Worker parity; no default mirror replacement',
        records,
        hashes,
      },
      null,
      2,
    ),
  );
  console.log('PASS native object observation:', output);
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
}
