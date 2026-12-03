import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import type { NativeOpenCommand } from '../../studio/contracts/compiled-project.ts';
import type { SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';
import type { RuntimeAssetReference } from '../../studio/contracts/runtime-session-protocol.ts';
import {
  compileNativeAudioV2,
  installAudioSchemaV2,
} from '../../studio/compiler/native-audio-v2.ts';
import { compileNativeModule } from '../../studio/compiler/native-module-compiler.ts';
import { NativeRuntimeClient } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import { NativeWorldProjection } from '../../studio/presentation/native-world-projection.ts';
import { NativeAudioProjectionV2 } from '../../studio/presentation/native-audio-projection-v2.ts';
import { createUiAudioFixture } from './ui-audio-fixture.ts';
import { createUiAudioTargetFixture } from './ui-audio-target-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';

const base = resolve('artifacts/engine-functional/r16-player-audio2-trace');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  files: string[] = [];
const original = createUiAudioFixture(join(out, 'original')),
  target = createUiAudioTargetFixture(join(out, 'target'));
files.push(...original.files, ...target.files);
const objects = target.scene.objects as SceneObjectDocument[],
  resources = target.resources as RuntimeAssetReference[];
const components = objects.flatMap((o) =>
  o.components.map(
    (c) =>
      [
        { object: o.id, component: c.id },
        { component_type: c.type, enabled: c.enabled, value: c.data },
      ] as NativeOpenCommand['components'][number],
  ),
);
const audio = compileNativeAudioV2(
  target.audio,
  components,
  resources,
  (path) => readFileSync(join(target.root, path)),
);
const initial = original.definition.command,
  registry = initial.registry as { components: Array<{ type: string }> };
const command = {
  ...structuredClone(initial),
  audio,
  components,
  objects: objects.map((o) => o.id),
  registry: installAudioSchemaV2({
    ...registry,
    components: registry.components.filter((c) => c.type !== 'audio:voice'),
  }),
  object_states: Object.fromEntries(
    objects.map((o) => [
      o.id,
      {
        name: o.name,
        parent: o.parentId,
        enabled: o.enabled,
        visible: o.visible ?? true,
        order: o.order,
      },
    ]),
  ),
  modules: initial.modules.map((m) => ({
    ...m,
    code: compileNativeModule(
      m.source,
      readFileSync(join(target.root, 'scripts/ui-audio.ts'), 'utf8'),
    ),
  })),
  systems: initial.systems.map((s) => ({
    ...s,
    writable: [
      ...s.writable,
      ...target.components.map((c) => ({
        object: c.object,
        component: c.component,
      })),
    ],
  })),
};
command.project_revision = createHash('sha256')
  .update(JSON.stringify(command))
  .digest('hex');
function record(name: string, value: unknown) {
  const path = join(out, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
}
record('command', command);
const bindings = [
  ...audio.voices.map((v) => v.key),
  ...audio.buses.map((b) => b.key),
  audio.listener,
  ...audio.voices.flatMap((v) => (v.emitter ? [v.emitter] : [])),
];
const keys = [...new Map(bindings.map((k) => [JSON.stringify(k), k])).values()];
const bound = new Set(keys.map((k) => JSON.stringify(k)));
const deps = await build({
  entryPoints: [process.argv[1]!],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  metafile: true,
});
const traces: unknown[][] = [];
const recoveries: unknown[] = [];
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'player-audio2-trace',
  'REAL_RUNTIME_REFERENCE_NOT_PLAYER_QUALIFICATION',
  [
    ...[1, 4, 8].map((batch) => ({
      id: 'neutral32voice-720tick-batch-' + batch,
      async run() {
        const client = new NativeRuntimeClient({
          executable: resolve('target/debug/game-runtime.exe'),
          projectRoot: target.root,
        });
        try {
          const opened = await client.request<{
            session: string;
            revision: string;
            object_metadata: unknown;
            transforms2d: unknown;
            transforms3d?: unknown;
          }>({
            ...command,
            component_observation: 'presentation-audio2-components/1',
          });
          const world = new NativeWorldProjection({
            tick: 0,
            objects: objects.map((o) => o.id),
            components,
          });
          world.installObjectState(
            opened.object_metadata,
            opened.transforms2d,
            opened.transforms3d,
          );
          const projection = new NativeAudioProjectionV2(
            world,
            audio,
            resources,
          );
          const steps: unknown[] = [];
          const payloads: Array<typeof projection.payload> = [];
          const checkpoint = (
            process: NativeRuntimeClient,
            id: typeof opened,
          ) =>
            process.request<{
              tick: number;
              objects: string[];
              components: unknown[];
            }>({
              op: 'checkpoint',
              session: id.session,
              revision: id.revision,
            });
          let restorePoint: Awaited<ReturnType<typeof checkpoint>> | undefined;
          for (let tick = 0, sequence = 0; tick < 720; sequence++) {
            const count = Math.min(
              batch,
              720 - tick,
              tick < 421 ? 421 - tick : 720 - tick,
            );
            const advanced = await client.request<{
              failure: unknown;
              ticks: unknown[];
            }>({
              op: 'advance',
              request: {
                protocol: 'native-session/6',
                session: opened.session,
                revision: opened.revision,
                sequence,
                expected_tick: tick,
                ticks: count,
                inputs: Array.from({ length: count }, () => []),
              },
            });
            assert.equal(advanced.failure, null);
            for (const raw of advanced.ticks) {
              const changes = world.applyRecords([raw]);
              projection.update(world, changes);
              const changedKeys = changes.components
                .filter((c) => bound.has(JSON.stringify(c.key)))
                .map((c) => c.key);
              const dirty = [
                ...new Map(
                  [
                    ...changedKeys,
                    ...changes.objects.flatMap((id) =>
                      keys.filter((k) => k.object === id),
                    ),
                  ].map((k) => [JSON.stringify(k), k]),
                ).values(),
              ];
              const observed = world
                .observe(dirty)
                .components.map((c) => [c.key, c.component]);
              const metadata = Object.fromEntries(
                [...new Set(dirty.map((k) => k.object))].map((id) => [
                  id,
                  {
                    enabled:
                      world.objectPresentation(id)?.metadata.effective
                        .enabled ?? true,
                  },
                ]),
              );
              const expected = projection.payload;
              payloads.push(expected);
              const master = world.tick >= 601 ? 0.5 : 1;
              const child =
                world.tick >= 181 && world.tick <= 240
                  ? 0
                  : world.tick >= 121 && world.tick <= 180
                    ? 0.5
                    : 1;
              const attenuation =
                world.tick >= 361 && world.tick <= 420
                  ? 0
                  : world.tick >= 301 && world.tick <= 360
                    ? 0.5
                    : 1;
              const gains = Object.fromEntries(
                expected.voices.map((v, i) => [
                  v.id,
                  0.025 * master * (i % 2 ? child * attenuation : 1),
                ]),
              );
              steps.push({
                tick: world.tick,
                components: observed,
                metadata,
                expected: dirty.length ? expected : null,
                gains,
              });
            }
            tick += count;
            if (tick === 421) restorePoint = await checkpoint(client, opened);
          }
          assert(restorePoint);
          record('checkpoint-' + batch, restorePoint);
          const restored = new NativeRuntimeClient({
            executable: resolve('target/debug/game-runtime.exe'),
            projectRoot: target.root,
          });
          try {
            const {
              op: _op,
              seed: _seed,
              objects: _objects,
              components: _components,
              object_states: _states,
              ...configuration
            } = command;
            const ro = await restored.request<typeof opened>({
              ...configuration,
              op: 'restore',
              checkpoint: restorePoint,
              object_state_model: true,
              component_observation: 'presentation-audio2-components/1',
            });
            assert.equal(ro.revision, opened.revision);
            assert.notEqual(ro.session, opened.session);
            const rw = NativeWorldProjection.fromTransferredCheckpoint(
              structuredClone(restorePoint),
              'presentation-audio2-components/1',
            );
            rw.installObjectState(
              ro.object_metadata,
              ro.transforms2d,
              ro.transforms3d,
            );
            const rp = new NativeAudioProjectionV2(rw, audio, resources);
            assert.deepEqual(rp.payload, payloads[420]);
            const recovery = {
              tick: 421,
              components: rw
                .observe(keys)
                .components.map((c) => [c.key, c.component]),
              metadata: Object.fromEntries(
                [...new Set(keys.map((k) => k.object))].map((id) => [
                  id,
                  {
                    enabled:
                      rw.objectPresentation(id)!.metadata.effective.enabled,
                  },
                ]),
              ),
              initial: rp.payload,
            };
            recoveries.push(recovery);
            for (let tick = 421, sequence = 0; tick < 720; sequence++) {
              const count = Math.min(batch, 720 - tick);
              const result = await restored.request<{
                failure: unknown;
                ticks: unknown[];
              }>({
                op: 'advance',
                request: {
                  protocol: 'native-session/6',
                  session: ro.session,
                  revision: ro.revision,
                  sequence,
                  expected_tick: tick,
                  ticks: count,
                  inputs: Array.from({ length: count }, () => []),
                },
              });
              assert.equal(result.failure, null);
              for (const raw of result.ticks) {
                rp.update(rw, rw.applyRecords([raw]));
                assert.deepEqual(rp.payload, payloads[rw.tick - 1]);
              }
              tick += count;
            }
            const final = await checkpoint(restored, ro);
            assert.deepEqual(final, await checkpoint(client, opened));
            record('recovered-' + batch, {
              recovery,
              restoredTicks: 299,
              everyPayloadEqual: true,
              final,
            });
          } finally {
            await restored.dispose();
          }
          traces.push(steps);
          record('trace-' + batch, { batch, opened, steps });
          return {
            batch,
            ticks: steps.length,
            voices: 32,
            clips: 4,
            restoredTicks: 299,
            restoreTick: 421,
          };
        } finally {
          await client.dispose();
        }
      },
    })),
    {
      id: 'cross-batch-equality-and-rust-reference',
      run() {
        assert.equal(traces.length, 3);
        assert.deepEqual(traces[0], traces[1]);
        assert.deepEqual(traces[0], traces[2]);
        assert.equal(recoveries.length, 3);
        assert.deepEqual(recoveries[0], recoveries[1]);
        assert.deepEqual(recoveries[0], recoveries[2]);
        const audioComponents = components.filter(([k]) =>
          bound.has(JSON.stringify(k)),
        );
        const metadata = Object.fromEntries(
          [...new Set(audioComponents.map(([k]) => k.object))].map((id) => [
            id,
            { enabled: true },
          ]),
        );
        const world = new NativeWorldProjection({
          tick: 0,
          objects: objects.map((o) => o.id),
          components,
        });
        const payload = new NativeAudioProjectionV2(world, audio, resources)
          .payload;
        const waves = Object.fromEntries(
          payload.resources.map((r) => [
            r.projectPath,
            readFileSync(join(target.root, r.projectPath)).toString('base64'),
          ]),
        );
        const reference = {
          version: 'r16-player-audio2-reference/1',
          scope:
            'Generated real Runtime audio2 trajectory; independent Rust projection/state/output checks required.',
          equivalentBatches: [1, 4, 8],
          source: audio,
          resources: payload.resources,
          components: audioComponents,
          metadata,
          waves,
          initial: payload,
          steps: traces[0],
          recovery: recoveries[0],
        };
        const path = 'fixtures/engine/runtime/audio2-player-reference.json';
        writeFileSync(path, JSON.stringify(reference) + '\n');
        files.push(path);
        return {
          path,
          ticks: 720,
          equivalentBatches: [1, 4, 8],
          notPlayerAcceptance: true,
        };
      },
    },
  ],
  [
    ...Object.keys(deps.metafile!.inputs),
    ...nativeRuntimeEvidenceSources().filter(
      (p) => !p.endsWith('audio2-player-reference.json'),
    ),
    'target/debug/game-runtime.exe',
    'docs/design/R16-PLAYER-AUDIO2-CONTRACT.json',
  ],
  () => files,
);
