/* eslint-disable prefer-spread -- Decoder.apply is a protocol method, not Function.apply. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import type { NativeOpenCommand } from '../../studio/contracts/compiled-project.ts';
import type { SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';
import type { RuntimeAssetReference } from '../../studio/contracts/runtime-session-protocol.ts';
import { compileNativeAudioV2 } from '../../studio/compiler/native-audio-v2.ts';
import { compileNativeModule } from '../../studio/compiler/native-module-compiler.ts';
import { NativeRuntimeClient } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { createUiAudioFixture } from './ui-audio-fixture.ts';
import { createUiAudioTargetFixture } from './ui-audio-target-fixture.ts';
import { runEngineGate } from './evidence.ts';

const base = 'artifacts/engine-functional/r16-audio2-delivery';
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-')),
  files: string[] = [];
const executable = resolve('target/debug/game-runtime.exe');
const deps = await build({
  entryPoints: ['scripts/engine/check-r16-audio2-delivery.ts'],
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
type Checkpoint = {
  tick: number;
  components: NativeOpenCommand['components'];
  state: unknown;
};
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
const registry = structuredClone(original.definition.command.registry) as {
  components: Array<{ type: string; [key: string]: unknown }>;
  [key: string]: unknown;
};
// Test-only bridge around the intentionally unavailable project selector. The
// real compiler produces controls2; real Runtime independently admits it. These
// scalar descriptors do not claim installed Studio inspectors or host outputs.
for (const c of target.components)
  if (!registry.components.some((d) => d.type === c.type)) {
    registry.components.push({
      type: c.type,
      label: c.type,
      fields: Object.entries(c.data).map(([name, value]) => ({
        name,
        type:
          typeof value === 'number'
            ? 'number'
            : typeof value === 'boolean'
              ? 'boolean'
              : typeof value === 'object'
                ? 'vec3'
                : 'string',
        default: value,
      })),
    });
  }
const sourceText = readFileSync(
  join(target.root, 'scripts/ui-audio.ts'),
  'utf8',
);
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
  NativeAudioEncoderV2,
  NativeAudioDecoderV2,
} from '../../studio/presentation/native-audio-bridge-v2.ts';
import { copyAudioPayloadV2 } from '../../studio/resource-validation/native-audio-delivery-v2.ts';
import type { NativeAudioPatchV2 } from '../../studio/contracts/native-audio-v2.ts';
const resources = target.resources as RuntimeAssetReference[];
const world = () =>
  new NativeWorldProjection({
    tick: 0,
    objects: command.objects,
    components: command.components,
  });
const initial = () =>
  new NativeAudioProjectionV2(world(), audio, resources).payload;
const identity = {
  session: 'session:test',
  revision: 'revision:test',
  tick: 0,
};
const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const reset = (payload = initial(), serial = 0): NativeAudioPatchV2 => ({
  version: 'native-worker-audio/2',
  session: identity.session,
  execution: identity.revision,
  serial,
  reset: true,
  payload,
});
const delta = (): NativeAudioPatchV2 => ({
  version: 'native-worker-audio/2',
  session: identity.session,
  execution: identity.revision,
  serial: 1,
  reset: false,
  baseSerial: 0,
  voices: [],
  buses: [],
  listener: null,
  emitters: [],
});
function replaceComponent(
  w: NativeWorldProjection,
  object: string,
  value: unknown,
  enabled = true,
) {
  const [key, previous] = command.components.find(
    ([k]) => k.object === object,
  )!;
  return w.applyRecords([
    {
      world: {
        tick: w.tick + 1,
        component_format: 'component-records/1',
        objects: [],
        components: [
          [key.object, key.component, previous.component_type, enabled, value],
        ],
      },
    },
  ]);
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'audio2-delivery',
  'INTERNAL_DERIVED_PROJECTION_STRICT_WIRE_REAL_RUNTIME_NOT_HOST_OUTPUT_OR_PERFORMANCE_QUALIFICATION',
  [
    {
      id: 'frozen-dto-owned-projection-and-idle-work',
      run() {
        const w = world(),
          p = new NativeAudioProjectionV2(w, audio, resources),
          e = new NativeAudioEncoderV2(),
          d = new NativeAudioDecoderV2();
        const first = p.payload;
        assert.equal(first.voices.length, 32);
        assert.equal(first.buses.length, 2);
        assert.equal(first.emitters.length, 1);
        assert(first.listener);
        assert.deepEqual(p.work, {
          voices: 32,
          buses: 2,
          listener: 1,
          emitters: 1,
        });
        const contract = JSON.parse(
          readFileSync('docs/design/R16-DELIVERY-CONTRACT.json', 'utf8'),
        );
        assert.deepEqual(
          Object.keys(first).sort(),
          contract.audio.payload.fields.sort(),
        );
        assert.deepEqual(
          Object.keys(first.source!).sort(),
          contract.audio.compiled.fields.sort(),
        );
        const packet = e.encode({ ...identity, payload: first })!;
        const received = d.apply(wire(packet), identity);
        assert.deepEqual(received.payload, first);
        assert.notEqual(received.payload, first);
        const counts = e.work;
        for (let tick = 1; tick <= 600; tick++) {
          p.update(w, { objects: [], components: [] });
          assert.equal(p.payload, first);
          const next = { ...identity, tick };
          assert.equal(e.encode({ ...next, payload: p.payload }), undefined);
          assert.equal(d.apply(undefined, next).payload, received.payload);
        }
        assert.deepEqual(e.work, counts);
        assert.deepEqual(p.work, {
          voices: 32,
          buses: 2,
          listener: 1,
          emitters: 1,
        });
        return raw('idle', {
          ticks: 600,
          projection: p.work,
          encoder: e.work,
          sharedEmitterRows: first.emitters.length,
        });
      },
    },
    {
      id: 'addressed-dirty-groups-and-atomic-projection',
      run() {
        const w = world(),
          p = new NativeAudioProjectionV2(w, audio, resources);
        const before = p.payload;
        const effects = { ...before.buses[1]!.state!, volume: 0.5 };
        p.update(w, replaceComponent(w, 'fixture:effects', effects));
        assert.equal(p.payload.voices, before.voices);
        assert.equal(p.payload.emitters, before.emitters);
        assert.equal(p.payload.listener, before.listener);
        assert.notEqual(p.payload.buses, before.buses);
        assert.equal(p.payload.buses[0], before.buses[0]);
        assert.equal(p.payload.buses[1]!.state!.volume, 0.5);
        assert.deepEqual(p.work, {
          voices: 32,
          buses: 3,
          listener: 1,
          emitters: 1,
        });
        const committed = p.payload;
        const a = replaceComponent(w, 'fixture:effects', {
          ...effects,
          volume: 0.25,
        });
        const b = replaceComponent(w, 'fixture:emitter', {
          ...before.emitters[0]!.state!,
          maximumDistance: 0,
        });
        assert.throws(
          () =>
            p.update(w, {
              objects: [],
              components: [...a.components, ...b.components],
            }),
          /audio2 delivery/,
        );
        assert.equal(p.payload, committed);
        const c = replaceComponent(
          w,
          'fixture:emitter',
          before.emitters[0]!.state,
        );
        p.update(w, {
          objects: [],
          components: [...a.components, ...c.components],
        });
        assert.equal(p.payload.buses[1]!.state!.volume, 0.25);
        const previous = p.payload;
        p.update(
          w,
          replaceComponent(
            w,
            'fixture:listener',
            previous.listener!.state,
            false,
          ),
        );
        assert.equal(p.payload.listener!.active, false);
        assert.equal(p.payload.voices, previous.voices);
        return raw('projection', {
          work: p.work,
          atomicInvalidDistance: true,
          untouchedGroupReuse: true,
        });
      },
    },
    {
      id: 'strict-receiver-malformed-reset-and-delta-atomicity',
      run() {
        const d = new NativeAudioDecoderV2();
        d.apply(wire(reset()), identity);
        const before = d.snapshot;
        const bad: Array<[string, unknown]> = [];
        // Deliberately malformed wire DTOs test runtime rejection.
        /* eslint-disable @typescript-eslint/no-explicit-any */
        const addReset = (name: string, edit: (v: any) => void) => {
          const p = wire(reset(initial(), 1));
          edit(p);
          bad.push([name, p]);
        };
        const addDelta = (name: string, edit: (v: any) => void) => {
          const p = wire(delta());
          edit(p);
          bad.push([name, p]);
        };
        /* eslint-enable @typescript-eslint/no-explicit-any */
        addReset('extra-payload-field', (p) => (p.payload.handle = 1));
        addReset(
          'wrong-source-version',
          (p) => (p.payload.source.version = 'native-audio-controls/1'),
        );
        addReset(
          'missing-emitter-field',
          (p) => delete p.payload.source.voices[0].emitter,
        );
        addReset(
          'duplicate-source-voice',
          (p) =>
            (p.payload.source.voices[1].id = p.payload.source.voices[0].id),
        );
        addReset(
          'cross-kind-key',
          (p) => (p.payload.source.listener = p.payload.source.buses[0].key),
        );
        addReset(
          'missing-master',
          (p) => (p.payload.source.buses[0].id = 'bus:other'),
        );
        addReset(
          'resource-hash',
          (p) => (p.payload.resources[0].sourceHash = '0'.repeat(64)),
        );
        addReset(
          'resource-traversal',
          (p) => (p.payload.resources[0].projectPath = '../x.wav'),
        );
        addReset('clip-bytes', (p) => p.payload.source.clips[0].decodedBytes++);
        addReset('missing-bound-voice', (p) => p.payload.voices.pop());
        addReset('duplicate-bound-emitter', (p) =>
          p.payload.emitters.push(p.payload.emitters[0]),
        );
        addReset('missing-listener', (p) => (p.payload.listener = null));
        addReset(
          'nonfinite-position',
          (p) => (p.payload.listener.state.position.x = NaN),
        );
        addReset(
          'future-anchor',
          (p) => (p.payload.voices[0].state.anchorTick = 1),
        );
        addReset(
          'voice-clock-overflow',
          (p) =>
            (p.payload.voices[0].state.playSequence =
              Number.MAX_SAFE_INTEGER + 1),
        );
        addReset(
          'voice-position-outside-clip',
          (p) => (p.payload.voices[0].state.positionUnits = 999999999),
        );
        addReset(
          'unexpected-state-field',
          (p) => (p.payload.voices[0].state.gain = 1),
        );
        addReset(
          'unbound-bus',
          (p) => (p.payload.voices[0].state.busId = 'bus:missing'),
        );
        addReset('active-null-state', (p) => (p.payload.buses[0].state = null));
        addReset('accessor-field', (p) =>
          Object.defineProperty(p.payload.listener.state, 'position', {
            enumerable: true,
            get() {
              throw Error('getter executed');
            },
          }),
        );
        addReset('hidden-field', (p) =>
          Object.defineProperty(p.payload, 'hidden', { value: 'bad' }),
        );
        addReset('symbol-field', (p) => (p.payload[Symbol('hidden')] = 1));
        addReset('array-hole', (p) => delete p.payload.voices[1]);
        addReset('array-extra', (p) => (p.payload.voices.extra = 1));
        addReset('foreign-prototype', (p) =>
          Object.setPrototypeOf(p.payload.listener.state, { inherited: true }),
        );
        addDelta('wrong-version', (p) => (p.version = 'native-worker-audio/1'));
        addDelta('wrong-session', (p) => (p.session = 'session:stale'));
        addDelta('wrong-execution', (p) => (p.execution = 'revision:stale'));
        addDelta('wrong-base', (p) => (p.baseSerial = 1));
        addDelta('skipped-serial', (p) => (p.serial = 2));
        addDelta(
          'duplicate-bus',
          (p) => (p.buses = [initial().buses[0], initial().buses[0]]),
        );
        addDelta(
          'unbound-emitter',
          (p) =>
            (p.emitters = [
              {
                ...initial().emitters[0],
                key: {
                  object: 'object:unknown',
                  component: 'instance:emitter',
                },
              },
            ]),
        );
        addDelta('partial-valid-then-invalid', (p) => {
          p.buses = [
            {
              ...initial().buses[0],
              state: { ...initial().buses[0]!.state, volume: 0.5 },
            },
          ];
          p.emitters = [
            {
              ...initial().emitters[0],
              state: { ...initial().emitters[0]!.state, maximumDistance: 0 },
            },
          ];
        });
        addDelta(
          'source-change-in-delta',
          (p) => (p.source = initial().source),
        );
        addDelta('getter-discriminant', (p) =>
          Object.defineProperty(p, 'reset', {
            enumerable: true,
            get() {
              throw Error('getter executed');
            },
          }),
        );
        for (const [name, packet] of bad) {
          assert.throws(
            () => d.apply(packet, identity),
            /audio2 delivery/,
            name,
          );
          assert.equal(d.snapshot, before, name);
          assert.equal(d.serial, 0, name);
        }
        assert.throws(() => d.apply(reset(), identity), /audio2 delivery/);
        const valid = wire(delta());
        assert(!valid.reset);
        valid.buses = [
          {
            ...initial().buses[0]!,
            state: { ...initial().buses[0]!.state!, volume: 0.5 },
          },
        ];
        const result = d.apply(valid, identity);
        valid.buses[0]!.state!.volume = 0.1;
        assert.equal(result.payload.buses[0]!.state!.volume, 0.5);
        assert.equal(result.payload.voices, before!.payload.voices);
        assert.equal(result.payload.source, before!.payload.source);
        return raw('negative-wire', {
          rejected: bad.map(([name]) => name),
          count: bad.length,
          getterExecuted: false,
          mutationDetached: true,
        });
      },
    },
    {
      id: 'reset-resource-binding-session-sequences-and-recovery',
      run() {
        const e = new NativeAudioEncoderV2(),
          d = new NativeAudioDecoderV2();
        let p = initial();
        const first = e.encode({ ...identity, payload: p })!;
        d.apply(wire(first), identity);
        const modified = structuredClone(p);
        modified.resources[0] = {
          ...modified.resources[0]!,
          projectPath: 'audio/other.wav',
        };
        p = copyAudioPayloadV2(modified, 0);
        const second = e.encode({ ...identity, payload: p })!;
        assert(second.reset);
        assert.equal(second.serial, 1);
        d.apply(wire(second), identity);
        assert.throws(() => d.apply(wire(first), identity), /audio2 delivery/);
        const moved = structuredClone(p);
        moved.source!.voices[0]!.key.object = 'object:rebound';
        p = copyAudioPayloadV2(moved, 0);
        const third = e.encode({ ...identity, payload: p })!;
        assert(third.reset);
        assert.equal(third.serial, 2);
        d.apply(wire(third), identity);
        // A receiver missing deltas can resynchronize from a later complete reset.
        const late = wire(reset(p, 9));
        d.apply(late, { ...identity, tick: 10 });
        assert.throws(
          () => d.apply(undefined, { ...identity, tick: 9 }),
          /audio2 delivery/,
        );
        const next = { ...identity, session: 'session:new' };
        const fresh = e.encode({ ...next, payload: p })!;
        assert(fresh.reset);
        assert.equal(fresh.serial, 0);
        d.apply(wire(fresh), next);
        assert.throws(() => d.apply(wire(third), next), /audio2 delivery/);
        const current = d.snapshot;
        const changed = wire(delta());
        changed.session = next.session;
        assert(!changed.reset);
        changed.listener = { ...p.listener!, active: false };
        const update = d.apply(changed, next);
        assert.equal(update.payload.listener!.active, false);
        assert.equal(update.payload.voices, current!.payload.voices);
        assert.throws(
          () => e.encode({ ...next, payload: structuredClone(p) }),
          /mutable projection payload/,
        );
        assert.equal(e.encode({ ...next, payload: p }), undefined);
        e.clear();
        d.clear();
        assert.throws(() => d.apply(undefined, next), /missing reset/);
        const empty = copyAudioPayloadV2(
          {
            version: 'native-audio-payload/2',
            source: null,
            resources: [],
            voices: [],
            buses: [],
            listener: null,
            emitters: [],
          },
          0,
        );
        d.apply(wire(e.encode({ ...next, payload: empty })), next);
        assert.equal(d.snapshot!.payload.source, null);
        return raw('sequences', {
          sameIdentityResetSerials: [0, 1, 2],
          resyncSerial: 9,
          newSessionSerial: 0,
          inactiveListenerExplicit: true,
        });
      },
    },
    {
      id: 'object-enabled-visibility-and-absent-bound-components',
      run() {
        const w = world();
        const metadata = Object.fromEntries(
          command.objects.map((object) => [
            object,
            {
              local: {
                name: object,
                parent: null,
                enabled: true,
                visible: true,
                order: 0,
              },
              effective: { enabled: true, visible: true },
              version: 0,
            },
          ]),
        );
        const matrices = Object.fromEntries(
          command.objects.map((object) => [object, [1, 0, 0, 1, 0, 0]]),
        );
        w.installObjectState(metadata, matrices);
        const p = new NativeAudioProjectionV2(w, audio, resources);
        const first = p.payload;
        const editObject = (
          object: string,
          enabled: boolean,
          visible: boolean,
        ) => {
          const prior = metadata[object]!;
          const next = {
            local: { ...prior.local, enabled, visible },
            effective: { enabled, visible: enabled && visible },
            version: prior.version + 1,
          };
          const changes = w.applyRecords([
            {
              world: {
                tick: w.tick + 1,
                component_format: 'component-records/1',
                objects: [],
                components: [],
                transform_computations: 0,
                object_metadata: [[object, next]],
                transforms2d: [],
              },
            },
          ]);
          metadata[object] = next;
          p.update(w, changes);
        };
        editObject('fixture:emitter', true, false);
        assert.equal(p.payload, first, 'hidden sound remains active');
        editObject('fixture:emitter', false, false);
        assert.equal(p.payload.emitters[0]!.active, false);
        assert.equal(p.payload.voices, first.voices);
        editObject('fixture:emitter', true, false);
        assert.equal(p.payload.emitters[0]!.active, true);
        for (const [key] of [
          command.components.find(([k]) => k.object === 'fixture:effects')!,
          command.components.find(([k]) => k.object === 'fixture:listener')!,
          command.components.find(([k]) => k.object === 'fixture:emitter')!,
          command.components.find(
            ([, c]) => c.component_type === 'audio:voice',
          )!,
        ]) {
          p.update(
            w,
            w.applyRecords([
              {
                world: {
                  tick: w.tick + 1,
                  component_format: 'component-records/1',
                  objects: [],
                  components: [[key.object, key.component, null, null, null]],
                  transform_computations: 0,
                  object_metadata: [],
                  transforms2d: [],
                },
              },
            ]),
          );
        }
        assert.deepEqual(p.payload.voices[0], {
          id: first.voices[0]!.id,
          active: false,
          state: null,
        });
        assert.deepEqual(p.payload.buses[1], {
          id: 'bus:effects',
          active: false,
          state: null,
        });
        assert.equal(p.payload.listener!.state, null);
        assert.equal(p.payload.listener!.active, false);
        assert.equal(p.payload.emitters[0]!.state, null);
        assert.equal(p.payload.emitters[0]!.active, false);
        const d = new NativeAudioDecoderV2();
        assert.deepEqual(
          d.apply(wire(reset(p.payload)), { ...identity, tick: w.tick })
            .payload,
          p.payload,
        );
        assert.deepEqual(p.recreate(world()).payload, first);
        return raw('activation', {
          hiddenRetainsSound: true,
          disabledReactivates: true,
          absentKinds: ['voice', 'bus', 'listener', 'emitter'],
          recreatedMatchesInitial: true,
        });
      },
    },
    ...[1, 4, 8].map((batch) => ({
      id: 'real-runtime-projection-wire-720tick-batch-' + batch,
      async run() {
        const c = new NativeRuntimeClient({
          executable,
          projectRoot: target.root,
        });
        try {
          const openedReply = await c.request<
            Identity & {
              object_metadata: unknown;
              transforms2d: unknown;
              transforms3d?: unknown;
            }
          >({
            ...command,
            observe_sdk_access: true,
          });
          const opened = {
            session: openedReply.session,
            revision: openedReply.revision,
            tick: openedReply.tick,
          };
          const w = world();
          w.installObjectState(
            openedReply.object_metadata,
            openedReply.transforms2d,
            openedReply.transforms3d,
          );
          const p = new NativeAudioProjectionV2(w, audio, resources),
            e = new NativeAudioEncoderV2(),
            d = new NativeAudioDecoderV2();
          d.apply(wire(e.encode({ ...opened, payload: p.payload })), opened);
          const packets: Array<{ tick: number; packet: NativeAudioPatchV2 }> =
            [];
          let snapshots: number | undefined;
          for (let tick = 0, sequence = 0; tick < 720; sequence++) {
            const count = Math.min(batch, 720 - tick);
            const response = await c.request<Advance>({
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
            assert.equal(response.failure, null);
            assert.equal(response.work.module_compilations, 1);
            snapshots ??= response.world_work.full_world_snapshots;
            assert.equal(response.world_work.full_world_snapshots, snapshots);
            for (const receipt of response.ticks) {
              const before = p.payload;
              p.update(w, w.applyRecords([receipt]));
              const now = { ...opened, tick: w.tick },
                packet = e.encode({ ...now, payload: p.payload });
              const received = d.apply(
                packet === undefined ? undefined : wire(packet),
                now,
              );
              assert.deepEqual(received.payload, p.payload);
              if (packet) packets.push({ tick: w.tick, packet });
              if ([121, 181, 241, 301, 361, 421, 601].includes(w.tick)) {
                assert(packet && !packet.reset);
                assert.equal(packet.voices.length, 0);
                assert.equal(p.payload.voices, before.voices);
              }
              if (w.tick === 301)
                assert.equal(
                  received.payload.emitters[0]!.state!.position.x,
                  5.5,
                );
              if (w.tick === 361)
                assert.equal(
                  received.payload.emitters[0]!.state!.position.x,
                  10,
                );
              if (w.tick === 421)
                assert.equal(
                  received.payload.emitters[0]!.state!.position.x,
                  1,
                );
              if (w.tick === 181)
                assert.equal(received.payload.buses[1]!.state!.muted, true);
              if (w.tick === 241)
                assert.equal(received.payload.buses[1]!.state!.muted, false);
            }
            tick += count;
          }
          assert.deepEqual(
            packets.map((p) => p.tick),
            [1, 121, 181, 241, 301, 361, 421, 481, 511, 541, 601, 661],
          );
          const checkpoint = await c.request<
            Checkpoint & { objects: string[] }
          >({
            op: 'checkpoint',
            session: opened.session,
            revision: opened.revision,
          });
          const restored = p.recreate(
            NativeWorldProjection.fromCheckpoint(checkpoint),
          );
          assert.deepEqual(restored.payload, d.snapshot!.payload);
          assert(packets.every((p) => !p.packet.reset));
          return raw('runtime-batch-' + batch, {
            batch,
            ticks: 720,
            packets,
            projection: p.work,
            encoder: e.work,
            sourceObservation:
              'all components; no new presentation filter registered',
            restorePayloadEqual: true,
            moduleCompilations: 1,
            fullWorldSnapshotsBetweenExplicitCheckpoints: 0,
          });
        } finally {
          await c.dispose();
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
    'docs/design/R16-DELIVERY-CONTRACT.json',
    'docs/design/R16-TARGET-SOURCE-SEMANTICS.json',
  ],
  () => files,
);
