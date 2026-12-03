import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import frozen from '../../docs/design/R16-TARGET-SOURCE-SCHEMAS.json' with { type: 'json' };
import installed from '../../schemas/native-audio-source-v2.schema.json' with { type: 'json' };
import type { SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';
import type { NativeOpenCommand } from '../../studio/contracts/compiled-project.ts';
import type { NativeAudioBindingsV2 } from '../../studio/contracts/native-audio-v2.ts';
import type { RuntimeAssetReference } from '../../studio/contracts/runtime-session-protocol.ts';
import { compileNativeAudioV2 } from '../../studio/compiler/native-audio-v2.ts';
import { compileNativeAudio } from '../../studio/compiler/native-audio.ts';
import {
  decodeNativeAudioWave,
  nativeAudioWaveMetadata,
} from '../../studio/compiler/native-audio-wave.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { createUiAudioTargetFixture } from './ui-audio-target-fixture.ts';
import { runEngineGate } from './evidence.ts';

const base = 'artifacts/engine-functional/r16-audio2-compiler';
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-'));
const files: string[] = [];
const hash = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const deps = await build({
  entryPoints: ['scripts/engine/check-r16-audio2-compiler.ts'],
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
function wave(
  bits: number,
  codec: number,
  channels: number,
  values: number[],
  extended = false,
) {
  const data = (values.length * bits) / 8,
    fmt = extended ? 40 : 16;
  const bytes = Buffer.alloc(12 + 8 + fmt + 8 + data + (data % 2));
  bytes.write('RIFF');
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(fmt, 16);
  bytes.writeUInt16LE(extended ? 65534 : codec, 20);
  bytes.writeUInt16LE(channels, 22);
  bytes.writeUInt32LE(48000, 24);
  bytes.writeUInt32LE((48000 * channels * bits) / 8, 28);
  bytes.writeUInt16LE((channels * bits) / 8, 32);
  bytes.writeUInt16LE(bits, 34);
  if (extended) {
    bytes.writeUInt16LE(22, 36);
    bytes.writeUInt16LE(bits, 38);
    Buffer.from('0000000000001000800000aa00389b71', 'hex').copy(bytes, 44);
    bytes.writeUInt32LE(codec, 44);
  }
  bytes.write('data', 20 + fmt);
  bytes.writeUInt32LE(data, 24 + fmt);
  values.forEach((v, i) => {
    const offset = 28 + fmt + (i * bits) / 8;
    if (codec === 3) {
      if (bits === 32) bytes.writeFloatLE(v, offset);
      else bytes.writeDoubleLE(v, offset);
    } else if (bits === 8) bytes.writeUInt8(v, offset);
    else bytes.writeIntLE(v, offset, bits / 8);
  });
  return bytes;
}

let fixture: ReturnType<typeof createUiAudioTargetFixture>;
let components: NativeOpenCommand['components'];
const read = (path: string, limit: number) => {
  const bytes = readFileSync(join(fixture.root, path));
  assert(bytes.length <= limit);
  return bytes;
};
function input() {
  return {
    source: structuredClone(fixture.audio) as NativeAudioBindingsV2,
    components: structuredClone(components),
    resources: structuredClone(fixture.resources) as RuntimeAssetReference[],
  };
}
type Input = ReturnType<typeof input>;
const compile = (v: Input) =>
  compileNativeAudioV2(v.source, v.components, v.resources, read);
function state(v: Input, object: string) {
  return v.components.find(([key]) => key.object === object)![1].value;
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'audio2-compiler',
  'INTERNAL_COMPILER_AND_PCM_ONLY_PUBLIC_RUNTIME_HOST_QUALIFICATION_NOT_RUN',
  [
    {
      id: 'frozen-schema-and-full-neutral-source-32-voices-4-clips',
      run() {
        for (const name of Object.keys(installed.$defs) as Array<
          keyof typeof installed.$defs
        >)
          assert.deepEqual(installed.$defs[name], frozen.$defs[name]);
        fixture = createUiAudioTargetFixture(out);
        files.push(...fixture.files);
        components = fixture.scene.objects.flatMap((o: SceneObjectDocument) =>
          o.components.map(
            (c) =>
              [
                { object: o.id, component: c.id },
                { component_type: c.type, enabled: c.enabled, value: c.data },
              ] as NativeOpenCommand['components'][number],
          ),
        );
        const v = input(),
          before = structuredClone(v),
          result = compile(v);
        assert.equal(result.voices.length, 32);
        assert.equal(result.clips.length, 4);
        assert.equal(result.version, 'native-audio-controls/2');
        assert.deepEqual(result.buses, fixture.audio.buses);
        assert.deepEqual(result.listener, fixture.audio.listener);
        assert.deepEqual(result.voices, fixture.audio.voices);
        assert.equal(
          result.clips.reduce((n, c) => n + c.decodedBytes, 0),
          1536000,
        );
        for (const clip of result.clips) {
          assert.equal(clip.sample_rate, 48000);
          assert.equal(clip.channels, 2);
          assert.equal(clip.frames, 48000);
          assert.equal(
            clip.sha256,
            fixture.resources.find((r) => r.id === clip.id)!.sourceHash,
          );
        }
        assert.deepEqual(v, before);
        result.voices[0]!.key.object = 'mutated:compiled';
        result.buses[0]!.key.object = 'mutated:compiled';
        result.listener.object = 'mutated:compiled';
        assert.deepEqual(
          v,
          before,
          'compiled DTO must not retain mutable authored binding objects',
        );
        return raw('neutral-source', {
          compiled: compile(v),
          bindings: fixture.audio,
          scope: 'INTERNAL_COMPILER_ONLY',
          publicSelection: 'UNAVAILABLE',
        });
      },
    },
    {
      id: 'actual-full-pcm-decode-integer-float-extensible-and-stereo-order',
      run() {
        const results = [];
        for (const codec of [1, 3])
          for (const bits of codec === 1 ? [8, 16, 24, 32] : [32, 64])
            for (const channels of [1, 2])
              for (const extended of [false, true]) {
                const scale = 2 ** (bits - 1);
                const values =
                  codec === 3
                    ? [-1, 0.25, 0, 0.75]
                    : bits === 8
                      ? [0, 160, 128, 224]
                      : [-scale, scale / 4, 0, (3 * scale) / 4];
                const bytes = wave(bits, codec, channels, values, extended);
                const result = decodeNativeAudioWave(bytes);
                assert.deepEqual(
                  Array.from(result.samples),
                  [-1, 0.25, 0, 0.75],
                );
                const { samples, ...metadata } = result;
                assert.deepEqual(metadata, nativeAudioWaveMetadata(bytes));
                assert.equal(result.frames, 4 / channels);
                assert.equal(samples.byteLength, 16);
                results.push({
                  bits,
                  codec,
                  extended,
                  samples: Array.from(samples),
                  ...metadata,
                });
              }
        const pcm = wave(16, 1, 2, [-32768, 32767, -1, 1]);
        assert.deepEqual(Array.from(decodeNativeAudioWave(pcm).samples), [
          -1,
          32767 / 32768,
          -1 / 32768,
          1 / 32768,
        ]);
        // Final sample, not just a prefix, is decoded and validated.
        const bad = wave(32, 3, 2, [...Array<number>(4095).fill(0), NaN]);
        assert.throws(() => decodeNativeAudioWave(bad), /Nonfinite/);
        return raw('pcm-formats', {
          formats: results,
          finalSampleNonfiniteRejected: true,
        });
      },
    },
    {
      id: 'bounded-pcm-malformed-container-nonfinite-and-preallocation-budget',
      run() {
        const negatives: string[] = [];
        const rejects = (id: string, bytes: Buffer, budget?: number) => {
          assert.throws(() => decodeNativeAudioWave(bytes, budget), id);
          negatives.push(id);
        };
        const valid = wave(16, 1, 2, [-32768, 16384, 0, 0]);
        for (const [name, mutate] of [
          ['riff-length', (b: Buffer) => b.writeUInt32LE(1, 4)],
          ['codec', (b: Buffer) => b.writeUInt16LE(6, 20)],
          ['channels', (b: Buffer) => b.writeUInt16LE(3, 22)],
          ['rate', (b: Buffer) => b.writeUInt32LE(7999, 24)],
          ['byte-rate', (b: Buffer) => b.writeUInt32LE(1, 28)],
          ['align', (b: Buffer) => b.writeUInt16LE(1, 32)],
          ['bits', (b: Buffer) => b.writeUInt16LE(12, 34)],
          ['partial-frame', (b: Buffer) => b.writeUInt32LE(7, 40)],
          ['zero-data', (b: Buffer) => b.writeUInt32LE(0, 40)],
          ['missing-data', (b: Buffer) => b.write('JUNK', 36)],
        ] as const) {
          const bytes = Buffer.from(valid);
          mutate(bytes);
          rejects(name, bytes);
        }
        rejects('truncated', valid.subarray(0, valid.length - 1));
        for (const bits of [32, 64])
          for (const value of [NaN, Infinity, -Infinity])
            rejects(`float-${bits}-${value}`, wave(bits, 3, 1, [value]));
        rejects('f64-overflows-f32', wave(64, 3, 1, [1e300]));
        const badGuid = wave(16, 1, 1, [0, 0], true);
        badGuid[59]! ^= 1;
        rejects('bad-extensible-guid', badGuid);
        for (const budget of [0, 15, -1, 0.5, NaN, Infinity])
          rejects('budget-' + budget, valid, budget);
        assert.equal(decodeNativeAudioWave(valid, 16).samples.length, 4);
        const odd = wave(8, 1, 1, [128]);
        assert.equal(decodeNativeAudioWave(odd).frames, 1);
        const missingPadding = odd.subarray(0, odd.length - 1);
        missingPadding.writeUInt32LE(missingPadding.length - 8, 4);
        rejects('missing-odd-padding', missingPadding);
        return raw('pcm-rejections', negatives);
      },
    },
    {
      id: 'exact-component-bindings-values-and-original-voice-clock-admission',
      run() {
        const rows: Array<[string, (v: Input) => void]> = [
          [
            'source-version',
            (v) =>
              Object.assign(v.source, { version: 'native-audio-bindings/1' }),
          ],
          ['source-extra', (v) => Object.assign(v.source, { extra: true })],
          [
            'missing-master',
            (v) => {
              v.source.buses.shift();
            },
          ],
          [
            'duplicate-bus-id',
            (v) => {
              v.source.buses[1]!.id = 'bus:master';
            },
          ],
          [
            'duplicate-bus-key',
            (v) => {
              v.source.buses[1]!.key = v.source.buses[0]!.key;
            },
          ],
          [
            'missing-listener',
            (v) => {
              v.source.listener.object = 'missing:listener';
            },
          ],
          [
            'wrong-listener-type',
            (v) => {
              v.source.listener = v.source.buses[0]!.key;
            },
          ],
          [
            'disabled-listener',
            (v) => {
              v.components.find(
                ([k]) => k.object === 'fixture:listener',
              )![1].enabled = false;
            },
          ],
          [
            'disabled-bus',
            (v) => {
              v.components.find(
                ([k]) => k.object === 'fixture:master',
              )![1].enabled = false;
            },
          ],
          [
            'duplicate-component-key',
            (v) => {
              v.components.push(v.components[0]!);
            },
          ],
          [
            'bus-state-id',
            (v) => {
              state(v, 'fixture:master').busId = 'bus:wrong';
            },
          ],
          [
            'bus-volume-negative',
            (v) => {
              state(v, 'fixture:effects').volume = -0.1;
            },
          ],
          [
            'bus-volume-over',
            (v) => {
              state(v, 'fixture:effects').volume = 1.1;
            },
          ],
          [
            'bus-volume-nan',
            (v) => {
              state(v, 'fixture:effects').volume = NaN;
            },
          ],
          [
            'bus-volume-infinity',
            (v) => {
              state(v, 'fixture:effects').volume = Infinity;
            },
          ],
          [
            'bus-extra',
            (v) => {
              state(v, 'fixture:master').extra = true;
            },
          ],
          [
            'bus-muted-type',
            (v) => {
              state(v, 'fixture:master').muted = 1;
            },
          ],
          [
            'listener-position-extra',
            (v) => {
              state(v, 'fixture:listener').position = {
                x: 0,
                y: 0,
                z: 0,
                w: 1,
              };
            },
          ],
          [
            'listener-position-over',
            (v) => {
              state(v, 'fixture:listener').position = {
                x: 1e9 + 1,
                y: 0,
                z: 0,
              };
            },
          ],
          [
            'listener-position-array',
            (v) => {
              state(v, 'fixture:listener').position = [0, 0, 0];
            },
          ],
          [
            'emitter-position-nan',
            (v) => {
              state(v, 'fixture:emitter').position = { x: NaN, y: 0, z: 0 };
            },
          ],
          [
            'emitter-distance-equal',
            (v) => {
              state(v, 'fixture:emitter').maximumDistance = 1;
            },
          ],
          [
            'emitter-distance-reversed',
            (v) => {
              state(v, 'fixture:emitter').maximumDistance = 0.5;
            },
          ],
          [
            'emitter-distance-zero',
            (v) => {
              state(v, 'fixture:emitter').referenceDistance = 0;
            },
          ],
          [
            'emitter-distance-over',
            (v) => {
              state(v, 'fixture:emitter').maximumDistance = 1e9 + 1;
            },
          ],
          [
            'emitter-missing',
            (v) => {
              v.source.voices[1]!.emitter = {
                object: 'missing:emitter',
                component: 'instance:emitter',
              };
            },
          ],
          [
            'emitter-wrong-type',
            (v) => {
              v.source.voices[1]!.emitter = v.source.listener;
            },
          ],
          [
            'emitter-disabled',
            (v) => {
              v.components.find(
                ([k]) => k.object === 'fixture:emitter',
              )![1].enabled = false;
            },
          ],
          [
            'voice-duplicate-id',
            (v) => {
              v.source.voices[1]!.id = v.source.voices[0]!.id;
            },
          ],
          [
            'voice-duplicate-key',
            (v) => {
              v.source.voices[1]!.key = v.source.voices[0]!.key;
            },
          ],
          [
            'voice-clock',
            (v) => {
              v.components.find(
                ([k]) => k.object === v.source.voices[0]!.key.object,
              )![1].value.anchorTick = 1;
            },
          ],
          [
            'voice-clip',
            (v) => {
              v.components.find(
                ([k]) => k.object === v.source.voices[0]!.key.object,
              )![1].value.clipId = 'clip:missing';
            },
          ],
          [
            'voice-bus',
            (v) => {
              v.components.find(
                ([k]) => k.object === v.source.voices[0]!.key.object,
              )![1].value.busId = 'bus:missing';
            },
          ],
          [
            'voice-count-129',
            (v) => {
              v.source.voices = Array.from(
                { length: 129 },
                () => v.source.voices[0]!,
              );
            },
          ],
          [
            'bus-count-33',
            (v) => {
              v.source.buses = Array.from(
                { length: 33 },
                () => v.source.buses[0]!,
              );
            },
          ],
        ];
        const observed = [];
        for (const [id, mutate] of rows) {
          const v = input();
          mutate(v);
          const before = structuredClone(v);
          assert.throws(() => compile(v), id);
          assert.deepEqual(v, before);
          observed.push(id);
        }
        return raw('binding-rejections', {
          count: observed.length,
          cases: observed,
        });
      },
    },
    {
      id: 'physical-hash-closure-aliases-and-resource-capacities',
      run() {
        const v = input(),
          first = v.resources[0]!;
        const alias: RuntimeAssetReference = {
          ...first,
          id: 'clip:alias',
          projectPath: 'assets/alias.wav',
        };
        const calls: string[] = [];
        const aliasRead = (path: string, limit: number) => {
          calls.push(path);
          return read(
            path === alias.projectPath ? first.projectPath : path,
            limit,
          );
        };
        const result = compileNativeAudioV2(
          v.source,
          v.components,
          [...v.resources, alias, { ...first, id: 'clip:same-path' }],
          aliasRead,
        );
        assert.equal(calls.length, 5);
        assert.equal(result.clips.length, 6);
        assert.deepEqual({ ...result.clips[4], id: first.id }, result.clips[0]);
        assert.throws(
          () =>
            compileNativeAudioV2(
              v.source,
              v.components,
              [...v.resources, alias],
              (path, limit) => {
                const bytes = aliasRead(path, limit);
                if (path === alias.projectPath) bytes[44]! ^= 1;
                return bytes;
              },
            ),
          /content changed/,
        );
        assert.throws(
          () =>
            compileNativeAudioV2(
              v.source,
              v.components,
              [
                ...v.resources,
                { ...first, id: 'clip:conflict', sourceHash: '0'.repeat(64) },
              ],
              read,
            ),
          /Conflicting/,
        );
        assert.throws(
          () =>
            compileNativeAudioV2(
              v.source,
              v.components,
              [...v.resources, first],
              read,
            ),
          /duplicate/,
        );
        assert.throws(
          () => compileNativeAudioV2(v.source, v.components, [], read),
          /1–1024/,
        );
        assert.throws(
          () =>
            compileNativeAudioV2(
              v.source,
              v.components,
              Array.from({ length: 1025 }, () => first),
              read,
            ),
          /1–1024/,
        );
        const derived = {
          ...first,
          sourceHash: '0'.repeat(64),
          derivedHash: first.sourceHash,
        };
        assert.equal(
          compileNativeAudioV2(
            v.source,
            v.components,
            [derived, ...v.resources.slice(1)],
            read,
          ).clips[0]!.sha256,
          first.sourceHash,
        );
        // Header metadata accepts this structurally valid float file; full audio2
        // compilation must reject its final NaN even with the correct content hash.
        const bad = wave(32, 3, 2, [0, 0, 0, NaN]);
        const badResources = v.resources.map((r) => ({
          ...r,
          sourceHash: hash(bad),
        }));
        assert.equal(nativeAudioWaveMetadata(bad).frames, 2);
        assert.throws(
          () =>
            compileNativeAudioV2(
              v.source,
              v.components,
              badResources,
              () => bad,
            ),
          /Nonfinite/,
        );
        return raw('resource-closure', {
          distinctPhysicalReads: calls.slice(0, 5),
          aliasClips: result.clips,
          badFullDecodeRejected: true,
          derivedHashVerified: true,
        });
      },
    },
    {
      id: 'actual-pcm-64MiB-per-clip-256MiB-aggregate-and-content-sharing',
      run() {
        // Four distinct 8-bit files, each exactly 64MiB after f32 decoding.
        // Encoded buffers stay below the frozen 25MiB limit.
        const bytes = Buffer.alloc(44 + 16 * 1024 * 1024, 128);
        wave(8, 1, 2, [128, 128]).copy(bytes, 0, 0, 44);
        bytes.writeUInt32LE(bytes.length - 8, 4);
        bytes.writeUInt32LE(bytes.length - 44, 40);
        const resources: RuntimeAssetReference[] = [];
        for (let i = 0; i < 5; i++) {
          bytes[44] = i;
          resources.push({
            id: i < 4 ? input().resources[i]!.id : 'clip:over',
            kind: 'audio',
            projectPath: `assets/big-${i}.wav`,
            sourceHash: hash(bytes),
          });
        }
        const readBig = (path: string) => {
          bytes[44] = Number(/big-(\d)/u.exec(path)![1]);
          return bytes;
        };
        const v = input();
        const exact = compileNativeAudioV2(
          v.source,
          v.components,
          resources.slice(0, 4),
          readBig,
        );
        assert.equal(
          exact.clips.reduce((sum, c) => sum + c.decodedBytes, 0),
          256 * 1024 * 1024,
        );
        assert.throws(
          () =>
            compileNativeAudioV2(v.source, v.components, resources, readBig),
          /budget/,
        );
        const aliases: RuntimeAssetReference[] = [
          ...resources.slice(0, 4),
          {
            ...resources[0]!,
            id: 'clip:shared',
            projectPath: 'assets/big-0-alias.wav',
          },
        ];
        assert.equal(
          compileNativeAudioV2(v.source, v.components, aliases, readBig).clips
            .length,
          5,
        );
        const tooBig = Buffer.alloc(bytes.length + 2);
        bytes.copy(tooBig);
        tooBig.writeUInt32LE(tooBig.length - 8, 4);
        tooBig.writeUInt32LE(tooBig.length - 44, 40);
        assert.throws(() => decodeNativeAudioWave(tooBig));
        return raw('decoded-budgets', {
          exactAggregateBytes: 268435456,
          perClipBytes: 67108864,
          fifthDistinctRejected: true,
          fifthAliasAdmitted: true,
          overPerClipRejected: true,
        });
      },
    },
    {
      id: 'admit-exact-128-voices-32-buses-1024-semantic-clips',
      run() {
        const v = input();
        v.resources = v.resources.filter((r) => r.kind === 'audio');
        const voiceTemplate = structuredClone(
          v.components.find(([, c]) => c.component_type === 'audio:voice')![1],
        );
        const busTemplate = structuredClone(
          v.components.find(([, c]) => c.component_type === 'audio:bus')![1],
        );
        v.components = v.components.filter(
          ([, c]) => !['audio:voice', 'audio:bus'].includes(c.component_type),
        );
        v.source.buses = Array.from({ length: 32 }, (_, i) => {
          const id = i === 0 ? 'bus:master' : `bus:capacity-${i}`;
          const key = { object: `bus:object-${i}`, component: 'instance:bus' };
          v.components.push([
            key,
            {
              ...structuredClone(busTemplate),
              value: { ...busTemplate.value, busId: id },
            },
          ]);
          return { id, key };
        });
        v.source.voices = Array.from({ length: 128 }, (_, i) => {
          const id = `voice:capacity-${i}`,
            key = { object: `voice:object-${i}`, component: 'instance:voice' };
          v.components.push([
            key,
            {
              ...structuredClone(voiceTemplate),
              value: {
                ...voiceTemplate.value,
                voiceId: id,
                busId: v.source.buses[i % 32]!.id,
              },
            },
          ]);
          return { id, key, emitter: null };
        });
        const first = v.resources[0]!;
        while (v.resources.length < 1024)
          v.resources.push({
            ...first,
            id: `clip:capacity-${v.resources.length}`,
          });
        const result = compile(v);
        assert.equal(result.voices.length, 128);
        assert.equal(result.buses.length, 32);
        assert.equal(result.clips.length, 1024);
        for (const field of [
          'anchorTick',
          'positionUnits',
          'playSequence',
          'volume',
          'voiceId',
          'busId',
          'clipId',
          'playing',
          'loop',
          'schemaVersion',
          'extra',
        ]) {
          const changed = structuredClone(v);
          const voice = changed.components.find(
            ([, c]) => c.component_type === 'audio:voice',
          )![1].value;
          voice[field] = field === 'volume' ? Infinity : 'invalid';
          assert.throws(() => compile(changed), field);
        }
        return raw('maximum-source-capacities', {
          voices: 128,
          buses: 32,
          clips: 1024,
          rejectedInvalidVoiceFields: 11,
        });
      },
    },
    {
      id: 'unchanged-original-wave-header-assertions',
      run() {
        const original = readFileSync(
          'scripts/check-r10-native-audio-project.ts',
          'utf8',
        );
        const start = original.indexOf('const wav = Buffer.alloc(2044);');
        const end = original.indexOf(
          'const manager = new ProjectManager',
          start,
        );
        assert(start > 0 && end > start);
        const body = original.slice(start, end);
        const path = join(out, 'original-metadata-assertions.mjs');
        writeFileSync(
          path,
          `import assert from 'node:assert/strict';\nimport { nativeAudioWaveMetadata } from ${JSON.stringify(pathToFileURL(resolve('studio/compiler/native-audio-wave.ts')).href)};\n${body}`,
        );
        files.push(path);
        const result = spawnSync(process.execPath, [path], {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 30000,
        });
        raw('original-metadata-process', {
          exit: result.status,
          stdout: result.stdout,
          stderr: result.stderr,
          error: result.error?.message,
        });
        assert.equal(result.status, 0, result.stdout + result.stderr);
        assert(!result.error);
        return {
          original: 'scripts/check-r10-native-audio-project.ts',
          scope: 'UNCHANGED_METADATA_ASSERTIONS_ONLY',
          originalIntegration: 'NOT_RUN_BY_THIS_CASE',
        };
      },
    },
    {
      id: 'original-voice-envelope-preserved-and-public-audio2-stays-unavailable',
      run() {
        const v = input();
        const old = compileNativeAudio(
          {
            version: 'native-audio-bindings/1',
            buses: v.source.buses.map((b) => b.id),
            voices: v.source.voices.map(({ id, key }) => ({ id, key })),
          },
          v.components,
          v.resources,
          read,
        );
        assert.equal(old.version, 'native-audio-controls/1');
        assert.equal(old.voices.length, 32);
        assert.deepEqual(Object.keys(old), [
          'version',
          'clips',
          'buses',
          'voices',
        ]);
        for (const clip of old.clips)
          assert.deepEqual(Object.keys(clip), ['id', 'sample_rate', 'frames']);
        assert.throws(
          () => prepareNativeProjectDefinition(fixture.root),
          /audio2 remains unavailable/,
        );
        return raw('scope-boundary', {
          old,
          publicProject10Audio2: 'REJECTED_UNAVAILABLE',
          runtime: 'NOT_IMPLEMENTED',
          hosts: 'NOT_IMPLEMENTED',
          performance: 'NOT_RUN',
        });
      },
    },
  ],
  [
    ...Object.keys(deps.metafile.inputs),
    'package-lock.json',
    'scripts/check-r10-native-audio-project.ts',
    'docs/design/R16-DELIVERY-CONTRACT.json',
    'docs/design/R16-TARGET-SOURCE-SEMANTICS.json',
  ],
  () => files,
);
