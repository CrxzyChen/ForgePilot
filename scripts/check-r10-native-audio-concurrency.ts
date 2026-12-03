import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { prepareNativeSessionDefinition } from '../studio/compiler/native-project-loader.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import { ProjectError } from '../studio/contracts/project.ts';
import { PlayerSaveStore } from '../studio/runtime-host/player-save-store.ts';

const specPath = 'docs/testing/R10-NATIVE-AUDIO-CONCURRENCY-v4.json';
const spec = JSON.parse(readFileSync(specPath, 'utf8')) as {
  presets: string[];
  repetitions: number;
  batches: number[];
  voices: number;
  overflowVoices: number;
};
const base = resolve('artifacts/r10-native-audio-concurrency-v4');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const executable = resolve('target/debug/game-runtime.exe');
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const paths = [
  'schemas/native-audio-source.schema.json',
  'schemas/native-audio-voice-component.json',
  ...nativeRuntimeEvidenceSources(),
  executable,
  specPath,
  'scripts/check-r10-native-audio-concurrency.ts',
];
const inputs = Object.fromEntries(paths.map((path) => [path, hash(path)]));
writeFileSync(join(out, 'inputs.json'), JSON.stringify(inputs, null, 2));
const cases: unknown[] = [];
try {
  for (const preset of spec.presets) {
    const root = join(out, preset);
    cpSync(
      resolve('artifacts/r10-native-audio-project-v1/run-BWam5e', preset),
      root,
      { recursive: true },
    );
    const manifestPath = join(root, 'scripts/runtime.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const scenePath = join(root, manifest.scene);
    const scene = JSON.parse(readFileSync(scenePath, 'utf8')) as SceneDocument;
    const actor = scene.objects.find((object) => object.id === 'actor:a')!;
    const original = actor.components.find(
      (component) => component.type === 'audio:voice',
    )!;
    const bindingsPath = join(root, 'assets/voices.json');
    const bindings = JSON.parse(readFileSync(bindingsPath, 'utf8'));
    const configure = (count: number) => {
      actor.components = Array.from({ length: count }, (_, i) => ({
        ...structuredClone(original),
        id: `instance:audio-${i}`,
        data: {
          ...original.data,
          voiceId: `voice:n${i}`,
          volume: 0.01 / spec.voices,
        },
      }));
      bindings.voices = actor.components.map((component, i) => ({
        id: `voice:n${i}`,
        key: { object: actor.id, component: component.id },
      }));
      manifest.systems[0].writable = bindings.voices.map(
        (binding: { key: unknown }) => binding.key,
      );
      for (const [path, value] of [
        [scenePath, scene],
        [bindingsPath, bindings],
        [manifestPath, manifest],
      ] as const)
        writeFileSync(path, JSON.stringify(value));
    };
    writeFileSync(
      join(root, manifest.modules[0].source),
      `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
for(let i=0;i<${spec.voices};i++){const voice='voice:n'+i;
if(ctx.tick===0)ctx.controlAudio({voice,control:{op:'play',clip:'clip:tone',looping:true}});
if(ctx.tick===4)ctx.controlAudio({voice,control:{op:'pause'}});
if(ctx.tick===10)ctx.controlAudio({voice,control:{op:'resume'}});
}ctx.setState({first:ctx.readAudio('voice:n0'),last:ctx.readAudio('voice:n127')});}});`,
    );
    configure(spec.overflowVoices);
    let rejection = '';
    try {
      prepareNativeSessionDefinition(root);
    } catch (error) {
      assert(error instanceof ProjectError);
      assert.equal(error.code, 'NATIVE_AUDIO_INVALID');
      const diagnostics = JSON.parse(error.message) as Array<{
        instancePath: string;
        keyword: string;
        params: { limit?: number };
      }>;
      assert(
        diagnostics.some(
          (row) =>
            row.instancePath === '/voices' &&
            row.keyword === 'maxItems' &&
            row.params.limit === spec.voices,
        ),
      );
      rejection = `${error.code}: ${error.message}`;
    }
    assert(
      rejection.includes('NATIVE_AUDIO'),
      `Expected audio admission error: ${rejection}`,
    );
    configure(spec.voices);
    const compiled = prepareNativeSessionDefinition(root);
    assert.equal(compiled.command.audio!.voices.length, spec.voices);
    assert.equal(compiled.command.audio!.clips.length, 1);
    const files = readdirSync(root, { recursive: true })
      .map((p) => join(root, String(p)))
      .filter((p) => statSync(p).isFile());
    const fixtureHashes = Object.fromEntries(
      files.map((path) => [path, hash(path)]),
    );
    writeFileSync(
      join(out, preset + '-inputs.json'),
      JSON.stringify(fixtureHashes, null, 2),
    );
    let reference: unknown;
    for (const batch of spec.batches) {
      for (let round = 0; round < spec.repetitions; round++) {
        const session = await NativeProjectSession.open(root, executable, {
          render: true,
          componentObservation: 'presentation-components/3',
        });
        const writerPid = session.pid;
        const saveRoot = join(out, 'saves', `${preset}-${batch}-${round}`);
        const store = new PlayerSaveStore(
          saveRoot,
          'fixture:audio-concurrency',
        );
        const slotPath = join(saveRoot, 'audio.json');
        let savedHash = '';
        const writeFailures: string[] = [];
        assert(Number.isSafeInteger(writerPid) && writerPid! > 0);
        const advance = async (target: NativeProjectSession, ticks: number) => {
          for (let i = 0; i < ticks; i += batch) {
            const result = await target.advance(
              Array.from({ length: Math.min(batch, ticks - i) }, () => []),
            );
            assert.equal(result.failure, null);
          }
        };
        let saved, expected, audio;
        try {
          await advance(session, 8);
          saved = await session.checkpoint();
          const receipt = await session.savePersistent(store, 'audio');
          assert.equal(receipt.status, 'saved');
          assert.equal(receipt.tick, 8);
          savedHash = receipt.sha256;
          assert(
            session
              .audioSnapshot()!
              .payload.voices.every(
                (row) => (row.state as { playing: boolean }).playing === false,
              ),
          );
          await advance(session, 4);
          expected = await session.checkpoint();
          audio = session.audioSnapshot()!.payload;
          const originalBytes = readFileSync(slotPath);
          for (const operation of ['fsyncSync', 'renameSync'] as const) {
            const original = fs[operation];
            let injected = 0;
            fs[operation] = () => {
              injected++;
              throw Error(`INJECTED_${operation}`);
            };
            syncBuiltinESMExports();
            try {
              await assert.rejects(session.savePersistent(store, 'audio'), {
                code: 'SAVE_WRITE_FAILED',
              });
            } finally {
              Object.assign(fs, { [operation]: original });
              syncBuiltinESMExports();
            }
            assert.equal(injected, 1);
            assert.deepEqual(readFileSync(slotPath), originalBytes);
            assert.deepEqual(await session.checkpoint(), expected);
            assert.deepEqual(session.audioSnapshot()!.payload, audio);
            assert.deepEqual(readdirSync(saveRoot).sort(), ['audio.json']);
            writeFailures.push(operation);
          }
          const retry = await session.savePersistent(store, 'recovered');
          assert.equal(retry.status, 'saved');
          assert.equal(retry.tick, 12);
          assert.equal(audio.voices.length, spec.voices);
          assert.equal(audio.resources.length, 1);
          assert(
            audio.voices.every(
              (row) => (row.state as { playing: boolean }).playing,
            ),
          );
        } finally {
          await session.close();
        }
        const restored = await NativeProjectSession.open(root, executable, {
          render: true,
          componentObservation: 'presentation-components/3',
        });
        const readerPid = restored.pid;
        assert(Number.isSafeInteger(readerPid) && readerPid! > 0);
        assert.notEqual(readerPid, writerPid);
        let restoreError = '';
        const diskRejections: string[] = [];
        try {
          const before = await restored.checkpoint();
          const beforeAudio = restored.audioSnapshot();
          const goodBytes = readFileSync(slotPath);
          assert.equal(
            (await restored.loadPersistent(store, 'missing')).status,
            'missing',
          );
          assert.deepEqual(await restored.checkpoint(), before);
          assert.deepEqual(restored.audioSnapshot(), beforeAudio);
          const corrupt = JSON.parse(goodBytes.toString('utf8'));
          corrupt.sha256 = '0'.repeat(64);
          for (const bytes of [
            goodBytes.subarray(0, 35),
            Buffer.from(JSON.stringify(corrupt)),
          ]) {
            writeFileSync(slotPath, bytes);
            await assert.rejects(restored.loadPersistent(store, 'audio'), {
              code: 'SAVE_CORRUPT',
            });
            assert.deepEqual(await restored.checkpoint(), before);
            assert.deepEqual(restored.audioSnapshot(), beforeAudio);
            assert.deepEqual(readFileSync(slotPath), bytes);
            diskRejections.push('SAVE_CORRUPT');
          }
          writeFileSync(slotPath, goodBytes);
          const serialized = JSON.stringify(saved);
          const forged = serialized.replace(
            /"volume":0\.000078125/u,
            '"volume":2',
          );
          assert.notEqual(forged, serialized);
          await assert.rejects(
            restored.restore(JSON.parse(forged)),
            (error) => {
              restoreError = String(error);
              return restoreError.includes('SDK_AUDIO_STATE_INVALID');
            },
          );
          assert.deepEqual(await restored.checkpoint(), before);
          assert.deepEqual(restored.audioSnapshot(), beforeAudio);
          const loaded = await restored.loadPersistent(
            new PlayerSaveStore(saveRoot, 'fixture:audio-concurrency'),
            'audio',
          );
          assert.equal(loaded.status, 'loaded');
          assert.equal(loaded.tick, 8);
          assert('sha256' in loaded);
          assert.equal(loaded.sha256, savedHash);
          assert.deepEqual(await restored.checkpoint(), saved);
          assert.deepEqual(readFileSync(slotPath), goodBytes);
          await advance(restored, 4);
          assert.deepEqual(await restored.checkpoint(), expected);
          assert.deepEqual(restored.audioSnapshot()!.payload, audio);
          assert.equal(
            (await restored.loadPersistent(store, 'recovered')).status,
            'loaded',
          );
          assert.deepEqual(await restored.checkpoint(), expected);
          assert.deepEqual(restored.audioSnapshot()!.payload, audio);
        } finally {
          await restored.close();
        }
        writeFileSync(
          join(out, `${preset}-${batch}-${round}-checkpoint.json`),
          JSON.stringify(expected),
        );
        if (reference === undefined) reference = expected;
        else assert.deepEqual(expected, reference);
        cases.push({
          preset,
          round,
          batch,
          writerPid,
          readerPid,
          restoreError,
          diskRejections,
          writeFailures,
          savedHash,
          slotPath,
          slotFileHash: hash(slotPath),
          voices: spec.voices,
          tick: 12,
          overflowRejection: rejection,
          restored: true,
        });
      }
    }
    for (const [path, expected] of Object.entries(fixtureHashes))
      assert.equal(hash(path), expected, path);
  }
  assert.equal(
    cases.length,
    spec.presets.length * spec.repetitions * spec.batches.length,
  );
  for (const [path, expected] of Object.entries(inputs))
    assert.equal(hash(path), expected, path);
  writeFileSync(
    join(out, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        cases,
        sourceHashesVerified: true,
        performanceQualification: false,
        audibleOutput: false,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ out, cases: cases.length }));
} catch (error) {
  writeFileSync(
    join(out, 'result.json'),
    JSON.stringify({ status: 'FAIL', cases, error: String(error) }, null, 2),
  );
  throw error;
}
