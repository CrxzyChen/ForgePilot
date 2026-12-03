import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
/* eslint-disable prefer-spread -- Decoder.apply is a protocol method, not Function.apply. */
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
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { createUiAudioFixture } from './ui-audio-fixture.ts';
import { createUiAudioTargetFixture } from './ui-audio-target-fixture.ts';
import { runEngineGate } from './evidence.ts';

const base = 'artifacts/engine-functional/r16-audio2-observation';
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-')),
  files: string[] = [];
const executable = resolve('target/debug/game-runtime.exe');
const deps = await build({
  entryPoints: ['scripts/engine/check-r16-audio2-observation.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  metafile: true,
  logLevel: 'silent',
});
function raw(name: string, value: unknown) {
  const path = join(out, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return value;
}
type Identity = { session: string; revision: string; tick: number };
type Advance = {
  failure: { code: string } | null;
  next_tick: number;
  ticks: unknown[];
  work: { module_compilations: number };
  world_work: { full_world_snapshots: number };
};
const original = createUiAudioFixture(join(out, 'original'));
const target = createUiAudioTargetFixture(join(out, 'target'));
files.push(...original.files, ...target.files);
const components = (target.scene.objects as SceneObjectDocument[]).flatMap(
  (o) =>
    o.components.map(
      (c) =>
        [
          { object: o.id, component: c.id },
          { component_type: c.type, enabled: c.enabled, value: c.data },
        ] as NativeOpenCommand['components'][number],
    ),
);
const privateKey = {
  object: 'fixture:master',
  component: 'instance:private-counter',
};
components.push([
  privateKey,
  {
    component_type: 'fixture:private-counter',
    enabled: true,
    value: { counter: 0 },
  },
]);
const audio = compileNativeAudioV2(
  target.audio,
  components,
  target.resources as RuntimeAssetReference[],
  (path, limit) => {
    const bytes = readFileSync(join(target.root, path));
    assert(bytes.length <= limit);
    return bytes;
  },
);
const previousRegistry = original.definition.command.registry as {
  components: Array<{ type: string; [key: string]: unknown }>;
  [key: string]: unknown;
};
const registry = installAudioSchemaV2({
  ...structuredClone(previousRegistry),
  components: structuredClone(
    previousRegistry.components.filter((c) => c.type !== 'audio:voice'),
  ),
});
registry.components.push({
  type: 'fixture:private-counter',
  label: 'Observation exclusion probe',
  fields: [{ name: 'counter', type: 'number', default: 0 }],
});
// Diagnostic derivative: preserve all frozen audio actions and add one unrelated
// authoritative counter so the selected stream must omit actual committed work.
const frozenSourceText = readFileSync(
  join(target.root, 'scripts/ui-audio.ts'),
  'utf8',
);
assert(frozenSourceText.includes('onFixedUpdate(ctx){'));
const sourceText = frozenSourceText.replace(
  'onFixedUpdate(ctx){',
  "onFixedUpdate(ctx){ctx.writeField('fixture:master','instance:private-counter','/counter',ctx.tick+1);",
);
raw('diagnostic-source', {
  sourceText,
  derivative:
    'frozen audio journey plus one unrelated private component write per Tick; not a performance fixture',
});
const command = {
  ...structuredClone(original.definition.command),
  audio,
  registry,
  components,
  objects: (target.scene.objects as SceneObjectDocument[]).map((o) => o.id),
  object_states: Object.fromEntries(
    (target.scene.objects as SceneObjectDocument[]).map((o) => [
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
  modules: original.definition.command.modules.map((m) => ({
    ...m,
    code: compileNativeModule(m.source, sourceText),
  })),
  systems: original.definition.command.systems.map((s) => ({
    ...s,
    writable: [
      ...s.writable,
      privateKey,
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
raw('compiled-program', command);

import { NativeWorldProjection } from '../../studio/presentation/native-world-projection.ts';
import { NativeAudioProjectionV2 } from '../../studio/presentation/native-audio-projection-v2.ts';
import {
  RuntimePublicationEncoder,
  applyRuntimePublication,
} from '../../studio/workspace/native-runtime-publication.ts';
import type { RuntimeSessionSummary } from '../../studio/workspace/workspace-types.ts';
import { NativeAudioDeliveryEncoder } from '../../studio/presentation/native-audio-delivery-bridge.ts';
import { createHostPresentationDecoders } from '../../studio/presentation/host-presentation-decoders.ts';
import { type NativeAudioDeliverySnapshot } from '../../studio/contracts/native-audio-delivery.ts';
function summary(
  snapshot: NativeAudioDeliverySnapshot | undefined,
  sequence = 0,
  generation = 1,
): RuntimeSessionSummary {
  return {
    status: snapshot ? 'running' : 'stopped',
    sessionId: snapshot?.session as `session:${string}` | undefined,
    executionRevision: snapshot?.revision,
    generation,
    sequence,
    tick: snapshot?.tick ?? 0,
    seed: 1601,
    stateHash: null,
    durationMs: null,
    nativeAudioSnapshot: snapshot,
  };
}
const resources = target.resources as RuntimeAssetReference[];
const world = () =>
  new NativeWorldProjection({
    tick: 0,
    objects: command.objects,
    components: command.components,
  });
const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const selection = 'presentation-audio2-components/1';
const selectedType = (type: string) =>
  type.startsWith('render:') ||
  [
    'core:transform',
    'core:transform2d',
    'core:transform3d',
    'animation:clock',
    'audio:voice',
    'ui:state',
    'audio:bus',
    'audio:listener',
    'audio:emitter',
  ].includes(type);
const initialWorld = {
  tick: 0,
  objects: command.objects,
  components: command.components,
};
const selectedWorld = () =>
  NativeWorldProjection.fromPreparedDefinition(
    initialWorld,
    selection as Parameters<
      typeof NativeWorldProjection.fromPreparedDefinition
    >[1],
  );
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'audio2-observation',
  process.argv.includes('--baseline')
    ? 'BASELINE'
    : 'CURRENT_SELECTED_RUNTIME_PROJECTION_NOT_PUBLIC_HOST_AUDIO',
  [
    {
      id: 'cold-and-transferred-selected-projection-preserves-audio2-and-excludes-private',
      run() {
        const extra = [
          { object: command.objects[0]!, component: 'instance:private' },
          {
            component_type: 'fixture:private',
            enabled: true,
            value: { counter: 1 },
          },
        ];
        const initial = {
          ...initialWorld,
          components: [...command.components, extra],
        };
        const cold = NativeWorldProjection.fromPreparedDefinition(
          initial,
          selection as Parameters<
            typeof NativeWorldProjection.fromPreparedDefinition
          >[1],
        );
        const restored = NativeWorldProjection.fromTransferredCheckpoint(
          structuredClone(initial),
          selection as Parameters<
            typeof NativeWorldProjection.fromPreparedDefinition
          >[1],
        );
        const expected = command.components
          .filter(([, c]) => selectedType(c.component_type))
          .map(([k]) => k.object + '#' + k.component)
          .sort();
        for (const w of [cold, restored]) {
          const got = w
            .objectIds()
            .flatMap((id) =>
              w
                .componentTypes(id)
                .map((c) => c.key.object + '#' + c.key.component),
            )
            .sort();
          assert.deepEqual(got, expected);
          assert.equal(
            w.observe([
              { object: command.objects[0]!, component: 'instance:private' },
            ]).components[0]!.component,
            null,
          );
          const p = new NativeAudioProjectionV2(w, audio, resources);
          assert(p.payload.voices.every((v) => v.active));
          assert(p.payload.buses.every((b) => b.active));
          assert(p.payload.listener!.active);
          assert(p.payload.emitters.every((e) => e.active));
        }
        const legacy = NativeWorldProjection.fromPreparedDefinition(
          initial,
          'presentation-components/4',
        );
        for (const c of target.components)
          assert.equal(
            legacy.observe([{ object: c.object, component: c.component }])
              .components[0]!.component,
            null,
          );
        return raw('cold', {
          selected: expected.length,
          privateExcluded: true,
          legacy4StillExcludesAudio2: true,
          restoredMatchesCold: true,
        });
      },
    },
    {
      id: 'installed-source2-engine-descriptors-exact-and-owned',
      run() {
        const schemas = JSON.parse(
          readFileSync('schemas/native-audio-source-v2.schema.json', 'utf8'),
        ).$defs;
        for (const kind of ['bus', 'listener', 'emitter']) {
          const descriptor = registry.components.find(
            (c) => c.type === 'audio:' + kind,
          )! as { fields: Array<{ name: string; default: unknown }> };
          assert(descriptor);
          assert.deepEqual(
            descriptor.fields.map((f) => f.name).sort(),
            schemas[kind].required.toSorted(),
          );
          const defaults = Object.fromEntries(
            descriptor.fields.map((f) => [f.name, structuredClone(f.default)]),
          );
          const value = target.components.find(
            (c) => c.type === 'audio:' + kind,
          )!.data;
          assert.equal(defaults.schemaVersion, value.schemaVersion);
          const invalid = { components: [descriptor] };
          assert.throws(() => installAudioSchemaV2(invalid), /override/);
        }
        const empty = { components: [] },
          a = installAudioSchemaV2(empty),
          b = installAudioSchemaV2(empty);
        assert.deepEqual(empty, { components: [] });
        assert.deepEqual(a, b);
        assert.notEqual(a.components[1], b.components[1]);
        assert.throws(() => installAudioSchemaV2(a), /override/);
        return raw('descriptors', {
          installed: a.components.map((c) => c.type),
          fieldsMatchFrozenSource: true,
          callerUnchanged: true,
          shadowingRejected: true,
          publicAdmission: 'UNAVAILABLE',
        });
      },
    },
    {
      id: 'ordinary-worker-new-selection-preserves-admitted-audio1-session',
      async run() {
        const direct = await NativeProjectSession.open(
          original.root,
          executable,
          { render: true },
        );
        let host:
          | Awaited<ReturnType<typeof NativeSessionHost.open>>
          | undefined;
        try {
          host = await NativeSessionHost.open(original.root, executable, {
            render: true,
            componentObservation: selection,
          });
          assert.deepEqual(
            host.audioSnapshot()!.payload,
            direct.audioSnapshot()!.payload,
          );
          for (let tick = 0; tick < 128; tick++) {
            assert.equal((await direct.advance([[]])).failure, null);
            assert.equal((await host.advance([[]])).failure, null);
            assert.deepEqual(
              host.audioSnapshot()!.payload,
              direct.audioSnapshot()!.payload,
            );
          }
          assert.deepEqual(await host.checkpoint(), await direct.checkpoint());
          return raw('ordinary-worker', {
            ticks: 128,
            selection,
            audioVersion: 'native-audio-controls/1',
            derivedPayloadAndAuthorityEqual: true,
            scope:
              'Actual production Worker with currently admitted project9/audio1; audio2 selected program covered by separate real-process cases, public Project10/audio2 still unavailable.',
          });
        } finally {
          await host?.close();
          await direct.close();
          await NativeSessionHost.shutdownIdleWorkers();
        }
      },
    },
    ...[1, 4, 8].map((batch) => ({
      id: 'selected-and-full-authority-audio2-720tick-batch-' + batch,
      async run() {
        const full = new NativeRuntimeClient({
            executable,
            projectRoot: target.root,
          }),
          selected = new NativeRuntimeClient({
            executable,
            projectRoot: target.root,
          });
        try {
          type Open = Identity & {
            object_metadata: unknown;
            transforms2d: unknown;
            transforms3d?: unknown;
            component_observation?: string;
          };
          const fo = await full.request<Open>({
            ...command,
            observe_sdk_access: true,
          });
          const so = await selected.request<Open>({
            ...command,
            component_observation: selection,
            observe_sdk_access: true,
          });
          assert.equal(so.component_observation, selection);
          assert.equal(fo.component_observation, undefined);
          assert.equal(so.revision, fo.revision);
          const fw = world(),
            sw = selectedWorld();
          fw.installObjectState(
            fo.object_metadata,
            fo.transforms2d,
            fo.transforms3d,
          );
          sw.installObjectState(
            so.object_metadata,
            so.transforms2d,
            so.transforms3d,
          );
          const fp = new NativeAudioProjectionV2(fw, audio, resources),
            sp = new NativeAudioProjectionV2(sw, audio, resources);
          const encoder = new NativeAudioDeliveryEncoder(),
            host = createHostPresentationDecoders().audio,
            publisher = new RuntimePublicationEncoder();
          const identity = {
            session: so.session,
            revision: so.revision,
            tick: so.tick,
          };
          host.apply(
            wire(encoder.encode({ ...identity, payload: sp.payload })),
            identity,
          );
          let published = applyRuntimePublication(
            undefined,
            publisher.encode(summary({ ...identity, payload: host.payload! })),
          );
          const checkpoint = (c: NativeRuntimeClient, id: Identity) =>
            c.request<{
              tick: number;
              objects: string[];
              components: unknown[];
            }>({
              op: 'checkpoint',
              session: id.session,
              revision: id.revision,
            });
          let restorePoint: Awaited<ReturnType<typeof checkpoint>> | undefined;
          let fullSnapshots: number | undefined,
            selectedSnapshots: number | undefined,
            selectedRows = 0,
            allRows = 0;
          const selectedKinds = new Set<string>(),
            changes: number[] = [];
          for (let tick = 0, sequence = 0; tick < 720; sequence++) {
            const count = Math.min(
              batch,
              720 - tick,
              tick < 421 ? 421 - tick : 720 - tick,
            );
            const request = (id: Identity) => ({
              op: 'advance',
              request: {
                protocol: 'native-session/6',
                session: id.session,
                revision: id.revision,
                sequence,
                expected_tick: tick,
                ticks: count,
                inputs: Array.from({ length: count }, () => []),
              },
            });
            const fr = await full.request<Advance>(request(fo)),
              sr = await selected.request<
                Advance & { component_observation: string }
              >(request(so));
            assert.equal(fr.failure, null);
            assert.equal(sr.failure, null);
            assert.equal(sr.component_observation, selection);
            assert.equal(sr.work.module_compilations, 1);
            fullSnapshots ??= fr.world_work.full_world_snapshots;
            selectedSnapshots ??= sr.world_work.full_world_snapshots;
            assert.equal(fr.world_work.full_world_snapshots, fullSnapshots);
            assert.equal(sr.world_work.full_world_snapshots, selectedSnapshots);
            assert.equal(fr.ticks.length, sr.ticks.length);
            for (let i = 0; i < count; i++) {
              const f = fr.ticks[i] as { world: { components: unknown[] } },
                s = sr.ticks[i] as {
                  world: {
                    components: Array<
                      [string, string, string | null, boolean | null, unknown]
                    >;
                  };
                };
              allRows += f.world.components.length;
              selectedRows += s.world.components.length;
              for (const row of s.world.components)
                if (row[2]) {
                  assert(selectedType(row[2]));
                  selectedKinds.add(row[2]);
                }
              fp.update(fw, fw.applyRecords([f]));
              const before = sp.payload;
              sp.update(sw, sw.applyRecords([s]));
              assert.deepEqual(sp.payload, fp.payload);
              if (sp.payload !== before) changes.push(sw.tick);
              const now = { ...identity, tick: sw.tick },
                packet = encoder.encode({ ...now, payload: sp.payload });
              host.apply(packet === undefined ? undefined : wire(packet), now);
              published = applyRuntimePublication(
                published,
                wire(
                  publisher.encode(
                    summary({ ...now, payload: host.payload! }, now.tick),
                  ),
                ),
              );
              assert.deepEqual(
                published.nativeAudioSnapshot!.payload,
                fp.payload,
              );
            }
            tick += count;
            if (tick === 421) {
              restorePoint = await checkpoint(selected, so);
              selectedSnapshots = undefined;
            }
          }
          assert.deepEqual(
            changes,
            [1, 121, 181, 241, 301, 361, 421, 481, 511, 541, 601, 661],
          );
          for (const kind of [
            'audio:voice',
            'audio:bus',
            'audio:emitter',
            'ui:state',
          ])
            assert(selectedKinds.has(kind), kind);
          const fc = await checkpoint(full, fo),
            sc = await checkpoint(selected, so);
          assert.deepEqual(sc, fc);
          assert.equal(
            allRows - selectedRows,
            720,
            'one private committed row per Tick omitted',
          );
          const privateState = sc.components.find(
            (row) =>
              Array.isArray(row) &&
              row[0].object === privateKey.object &&
              row[0].component === privateKey.component,
          ) as [unknown, { value: { counter: number } }];
          assert.equal(privateState[1].value.counter, 720);
          const restored = NativeWorldProjection.fromTransferredCheckpoint(
            structuredClone(sc),
            selection as Parameters<
              typeof NativeWorldProjection.fromTransferredCheckpoint
            >[1],
          );
          assert.deepEqual(sp.recreate(restored).payload, sp.payload);
          assert(restorePoint);
          const restoredProcess = new NativeRuntimeClient({
            executable,
            projectRoot: target.root,
          });
          try {
            const {
              op: _op,
              seed: _seed,
              objects: _objects,
              components: _components,
              object_states: _objectStates,
              ...configuration
            } = command;
            const ro = await restoredProcess.request<Open>({
              ...configuration,
              op: 'restore',
              checkpoint: restorePoint,
              object_state_model: true,
              component_observation: selection,
              observe_sdk_access: true,
            });
            assert.equal(ro.component_observation, selection);
            assert.equal(ro.revision, so.revision);
            assert.notEqual(ro.session, so.session);
            const rw = NativeWorldProjection.fromTransferredCheckpoint(
              structuredClone(restorePoint),
              selection,
            );
            rw.installObjectState(
              ro.object_metadata,
              ro.transforms2d,
              ro.transforms3d,
            );
            const rp = new NativeAudioProjectionV2(rw, audio, resources);
            let snapshots: number | undefined;
            for (let tick = 421, sequence = 0; tick < 720; sequence++) {
              const count = Math.min(batch, 720 - tick);
              const result = await restoredProcess.request<
                Advance & { component_observation: string }
              >({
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
              assert.equal(result.component_observation, selection);
              snapshots ??= result.world_work.full_world_snapshots;
              assert.equal(result.world_work.full_world_snapshots, snapshots);
              for (const receipt of result.ticks)
                rp.update(rw, rw.applyRecords([receipt]));
              tick += count;
            }
            assert.deepEqual(await checkpoint(restoredProcess, ro), fc);
            assert.deepEqual(rp.payload, fp.payload);
          } finally {
            await restoredProcess.dispose();
          }

          return raw('journey-' + batch, {
            batch,
            ticks: 720,
            restoreTick: 421,
            restoredTicks: 299,
            realRestoredAuthorityAndPayloadEqual: true,
            selection,
            authoritativeCheckpointExact: true,
            restoredSelectedPayloadExact: true,
            source2HostPublicationEveryTick: true,
            selectedKinds: [...selectedKinds],
            selectedRows,
            omittedPrivateRows: allRows - selectedRows,
            privateAuthorityFinal: 720,
            allRows,
            changes,
            projectionWork: sp.work,
            hotFullWorldSnapshots: 0,
            publicProjectSelection: 'UNAVAILABLE',
          });
        } finally {
          await full.dispose();
          await selected.dispose();
        }
      },
    })),
  ],
  [
    ...Object.keys(deps.metafile!.inputs).filter(
      (p) => !p.startsWith('node_modules/'),
    ),
    ...nativeRuntimeEvidenceSources(),
    executable,
    'docs/design/R16-AUDIO2-OBSERVATION-CONTRACT.json',
  ],
  () => files,
);
