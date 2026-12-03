import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { ProjectError } from '../../studio/contracts/project.ts';
import contract from '../../docs/testing/R16-CURRENT-AUDIO-COMPILER-v2.json' with { type: 'json' };
import { createAudio2PublicFixture } from './audio2-public-fixture.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r16-current-audio-admission');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'current-'));
const fixture = createAudio2PublicFixture(output, 'audio');
const deps = await build({
  entryPoints: ['scripts/engine/check-r16-current-audio-compiler.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  metafile: true,
  logLevel: 'silent',
});
const sourceHashes = Object.fromEntries(
  fixture.files.map((p) => [p, hashFile(p)]),
);
const unchanged = () => {
  for (const [path, expected] of Object.entries(sourceHashes))
    assert.equal(hashFile(path), expected, path);
};
const compile = () =>
  prepareNativeProjectDefinition(fixture.root).command.audio;
let audio: ReturnType<typeof compile>;
const rejected = (code: string) =>
  assert.throws(
    compile,
    (error: unknown) => error instanceof ProjectError && error.code === code,
  );

await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'current-audio-compiler-v2',
  'CURRENT_AUDIO_ONLY_COMPILER_NOT_DEVICE_HOST_OR_PERFORMANCE_QUALIFICATION',
  [
    {
      id: contract.cases[0]!.id,
      run() {
        assert.equal(
          hashFile(contract.legacyReceipt.path),
          contract.legacyReceipt.sha256,
        );
        const old = JSON.parse(
          readFileSync(contract.legacyReceipt.path, 'utf8'),
        );
        assert.equal(old.status, 'FAIL');
        assert.deepEqual(
          old.cases.map((c: { status: string }) => c.status),
          [...Array(8).fill('PASS'), 'FAIL'],
        );
        assert.equal(fixture.manifest.version, 'game-project/10');
        audio = compile();
        assert.equal(audio?.version, 'native-audio-controls/2');
        assert.equal(audio.voices.length, 32);
        assert.equal(audio.clips.length, 4);
        unchanged();
        return {
          version: audio.version,
          voices: 32,
          sharedClips: 4,
          originalCompiler: contract.legacyReceipt,
        };
      },
    },
    {
      id: contract.cases[1]!.id,
      run() {
        const path = join(fixture.root, 'assets/tone-0.wav');
        const before = readFileSync(path);
        const altered = Buffer.from(before);
        altered[altered.length - 1] = altered[altered.length - 1]! ^ 1;
        try {
          writeFileSync(path, altered);
          rejected('NATIVE_RESOURCE_HASH_MISMATCH');
        } finally {
          writeFileSync(path, before);
        }
        assert.deepEqual(compile(), audio);
        unchanged();
        return {
          code: 'NATIVE_RESOURCE_HASH_MISMATCH',
          originalBytesRestored: true,
          compiledAudioUnchanged: true,
        };
      },
    },
    {
      id: contract.cases[2]!.id,
      run() {
        const path = join(fixture.root, 'scripts/runtime.json');
        const before = readFileSync(path);
        const manifest = JSON.parse(before.toString('utf8'));
        manifest.audio.version = 'native-scene-audio/999';
        try {
          writeFileSync(path, JSON.stringify(manifest));
          rejected('NATIVE_AUDIO_INVALID');
        } finally {
          writeFileSync(path, before);
        }
        assert.deepEqual(compile(), audio);
        unchanged();
        return {
          code: 'NATIVE_AUDIO_INVALID',
          manifestRestored: true,
          compiledAudioUnchanged: true,
        };
      },
    },
  ],
  [
    ...Object.keys(deps.metafile.inputs),
    'package-lock.json',
    'sdk/game-sdk/game-sdk.d.ts',
    contract.legacyReceipt.path,
    process.execPath,
    resolve('node_modules/typescript/lib/typescript.js'),
    resolve('node_modules/typescript/package.json'),
  ],
  () => fixture.files,
);
