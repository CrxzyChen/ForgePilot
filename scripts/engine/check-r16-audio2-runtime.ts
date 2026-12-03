import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import type { NativeOpenCommand } from '../../studio/contracts/compiled-project.ts';
import type { SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';
import type { RuntimeAssetReference } from '../../studio/contracts/runtime-session-protocol.ts';
import { compileNativeAudioV2 } from '../../studio/compiler/native-audio-v2.ts';
import { compileNativeModule } from '../../studio/compiler/native-module-compiler.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { NativeRuntimeClient } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { createUiAudioFixture } from './ui-audio-fixture.ts';
import { createUiAudioTargetFixture } from './ui-audio-target-fixture.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const base = 'artifacts/engine-functional/r16-audio2-runtime';
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-')),
  files: string[] = [];
const executable = resolve('target/debug/game-runtime.exe');
const deps = await build({
  entryPoints: ['scripts/engine/check-r16-audio2-runtime.ts'],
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
const client = (binary = executable) =>
  new NativeRuntimeClient({ executable: binary, projectRoot: target.root });
const saved = (c: NativeRuntimeClient, identity: Identity) =>
  c.request<Checkpoint>({
    op: 'checkpoint',
    session: identity.session,
    revision: identity.revision,
  });
const state = (checkpoint: Checkpoint, object: string) =>
  checkpoint.components.find(([k]) => k.object === object)![1].value;
async function advance(
  c: NativeRuntimeClient,
  identity: Identity,
  from: number,
  to: number,
  batch: number,
  sequence: number,
) {
  let snapshotCount: number | undefined;
  for (let tick = from; tick < to;) {
    const count = Math.min(batch, to - tick);
    const result = await c.request<Advance>({
      op: 'advance',
      request: {
        protocol: 'native-session/6',
        session: identity.session,
        revision: identity.revision,
        sequence: sequence++,
        expected_tick: tick,
        ticks: count,
        inputs: Array.from({ length: count }, () => []),
      },
    });
    assert.equal(result.failure, null);
    assert.equal(result.next_tick, tick + count);
    assert.equal(result.ticks.length, count);
    assert.equal(result.work.module_compilations, 1);
    snapshotCount ??= result.world_work.full_world_snapshots;
    assert.equal(
      result.world_work.full_world_snapshots,
      snapshotCount,
      'no full world snapshot between explicit checkpoints',
    );
    tick += count;
  }
  return sequence;
}
function milestone(checkpoint: Checkpoint) {
  const voices = checkpoint.components.filter(
    ([, c]) => c.component_type === 'audio:voice',
  );
  assert.equal(voices.length, 32);
  const tick = checkpoint.tick;
  for (const [, c] of voices) {
    assert.equal(c.value.playSequence, 1);
    assert.equal(c.value.playing, tick < 481 || (tick >= 511 && tick < 661));
    if (tick === 541) {
      assert.equal(c.value.positionUnits, 720000);
      assert.equal(c.value.anchorTick, 540);
    }
    if (tick >= 661) assert.equal(c.value.positionUnits, 0);
  }
  assert.equal(
    state(checkpoint, 'fixture:effects').volume,
    tick >= 121 && tick < 241 ? 0.5 : 1,
  );
  assert.equal(
    state(checkpoint, 'fixture:effects').muted,
    tick >= 181 && tick < 241,
  );
  assert.equal(
    state(checkpoint, 'fixture:master').volume,
    tick >= 601 ? 0.5 : 1,
  );
  assert.deepEqual(state(checkpoint, 'fixture:emitter').position, {
    x: tick >= 301 && tick < 361 ? 5.5 : tick >= 361 && tick < 421 ? 10 : 1,
    y: 0,
    z: 0,
  });
}
let reference: Checkpoint | undefined;
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'audio2-runtime',
  'REAL_COMPILER_NATIVE_PROCESS_SDK2_INTERNAL_BRIDGE_NOT_PUBLIC_SELECTION_OR_HOST_AUDIO',
  [
    ...[1, 4, 8].map((batch) => ({
      id: 'neutral-32voice-720tick-journey-and-restore-batch-' + batch,
      async run() {
        const c = client();
        try {
          const identity = await c.request<Identity>({
            ...command,
            observe_sdk_access: true,
          });
          let tick = 0,
            sequence = 0;
          const trajectory = [];
          let restorePoint: Checkpoint | undefined;
          for (const end of [
            1, 121, 181, 241, 301, 361, 421, 481, 511, 541, 601, 661, 720,
          ]) {
            sequence = await advance(c, identity, tick, end, batch, sequence);
            tick = end;
            const checkpoint = await saved(c, identity);
            milestone(checkpoint);
            trajectory.push({
              tick,
              state: checkpoint.state,
              master: state(checkpoint, 'fixture:master'),
              effects: state(checkpoint, 'fixture:effects'),
              emitter: state(checkpoint, 'fixture:emitter'),
            });
            if (end === 421) restorePoint = checkpoint;
            if (end === 720) {
              if (reference) assert.deepEqual(checkpoint, reference);
              else reference = checkpoint;
              raw('checkpoint-batch-' + batch, checkpoint);
            }
          }
          assert(restorePoint && reference);
          const restored = client();
          try {
            const {
              objects: _objects,
              components: _components,
              object_states: _states,
              op: _op,
              seed: _seed,
              ...rest
            } = command;
            const opened = await restored.request<Identity>({
              ...rest,
              op: 'restore',
              checkpoint: restorePoint,
              object_state_model: true,
              observe_sdk_access: true,
            });
            assert.equal(opened.revision, identity.revision);
            assert.notEqual(opened.session, identity.session);
            assert.deepEqual(await saved(restored, opened), restorePoint);
            await advance(restored, opened, 421, 720, batch, 0);
            assert.deepEqual(await saved(restored, opened), reference);
          } finally {
            await restored.dispose();
          }
          return raw('journey-batch-' + batch, {
            batch,
            ticks: 720,
            restoreTick: 421,
            trajectory,
            voices: 32,
            clips: 4,
            pcmBytes: 1536000,
            realRuntimeProcess: true,
            audibleOutput: 'NOT_RUN',
          });
        } finally {
          await c.dispose();
        }
      },
    })),
    {
      id: 'real-process-invalid-spatial-state-rolls-back-entire-tick',
      async run() {
        const bad = structuredClone(command);
        bad.modules[0]!.code = compileNativeModule(
          'scripts/ui-audio.ts',
          sourceText.replace(
            'if(ctx.tick===0)',
            "if(ctx.tick===1){ctx.writeField('fixture:master','instance:bus','/volume',0.25);ctx.writeField('fixture:emitter','instance:emitter','/maximumDistance',0.5);ctx.controlAudio!({voice:'voice:neutral-00',control:{op:'seek',frame:12000}});ctx.setState({bad:true});}if(ctx.tick===0)",
          ),
        );
        const c = client();
        try {
          const identity = await c.request<Identity>({
            ...bad,
            observe_sdk_access: true,
          });
          await advance(c, identity, 0, 1, 1, 0);
          const before = await saved(c, identity);
          const result = await c.request<Advance>({
            op: 'advance',
            request: {
              protocol: 'native-session/6',
              session: identity.session,
              revision: identity.revision,
              sequence: 1,
              expected_tick: 1,
              ticks: 1,
              inputs: [[]],
            },
          });
          assert.equal(result.failure?.code, 'SDK_AUDIO_STATE_INVALID');
          assert.equal(result.next_tick, 1);
          assert.deepEqual(await saved(c, identity), before);
          const failedRetry = await c.request<Advance>({
            op: 'advance',
            request: {
              protocol: 'native-session/6',
              session: identity.session,
              revision: identity.revision,
              sequence: 2,
              expected_tick: 1,
              ticks: 1,
              inputs: [[]],
            },
          });
          assert.equal(failedRetry.failure?.code, 'SDK_SESSION_FAILED');
          assert.equal(failedRetry.next_tick, 1);
          assert.deepEqual(await saved(c, identity), before);
          return raw('failed-tick', {
            failure: result.failure,
            tick: 1,
            checkpointUnchanged: true,
            failedSessionRetained: true,
          });
        } finally {
          await c.dispose();
        }
      },
    },
    {
      id: 'public-selector-still-unavailable-and-native-metadata-forgery-rejected',
      async run() {
        assert.throws(
          () => prepareNativeProjectDefinition(target.root),
          /audio2 remains unavailable/,
        );
        const c = client();
        try {
          const bad = structuredClone(command);
          bad.audio.clips[0]!.decodedBytes--;
          await assert.rejects(() => c.request(bad));
          return {
            publicProjectSelection: 'UNAVAILABLE',
            forgedDecodedBytes: 'REJECTED',
            hostDelivery: 'NOT_IMPLEMENTED',
          };
        } finally {
          await c.dispose();
        }
      },
    },
    {
      id: 'audio1-original-binary-and-current-runtime-checkpoint-identical',
      async run() {
        const baseline = JSON.parse(
          readFileSync(
            'artifacts/engine-functional/r16-audio2-runtime-baseline/run-i8_lw13d/baseline.json',
            'utf8',
          ),
        );
        const prior = baseline.files.find(
          (f: { path: string }) => f.path === 'target/debug/game-runtime.exe',
        );
        assert.equal(hashFile(prior.snapshot), prior.sha256);
        const old = join(out, 'before-game-runtime.exe');
        copyFileSync(prior.snapshot, old);
        files.push(old);
        const results: Array<{ revision: string; checkpoint: Checkpoint }> = [];
        for (const binary of [old, executable]) {
          const c = client(binary);
          try {
            const identity = await c.request<Identity>({
              ...original.definition.command,
              observe_sdk_access: true,
            });
            await advance(c, identity, 0, 24, 4, 0);
            results.push({
              revision: identity.revision,
              checkpoint: await saved(c, identity),
            });
          } finally {
            await c.dispose();
          }
        }
        assert.deepEqual(results[0], results[1]);
        return raw('original-revision-parity', {
          oldHash: prior.sha256,
          currentHash: hashFile(executable),
          revision: results[0]!.revision,
          checkpoint: results[0]!.checkpoint,
          exactParity: true,
        });
      },
    },
  ],
  [
    ...Object.keys(deps.metafile.inputs),
    ...nativeRuntimeEvidenceSources(),
    executable,
    'docs/design/R16-DELIVERY-CONTRACT.json',
    'docs/design/R16-MEASUREMENT-CONTRACT.json',
    'artifacts/engine-functional/r16-audio2-runtime-baseline/run-i8_lw13d/baseline.json',
  ],
  () => files,
);
