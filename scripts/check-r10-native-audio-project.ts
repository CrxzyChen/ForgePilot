import { describeRuntimeSdk } from '../studio/capabilities/game-sdk-description.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { prepareNativeSessionDefinition } from '../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';
import { nativeAudioWaveMetadata } from '../studio/compiler/native-audio-wave.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-native-audio-project-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const executable = resolve('target/debug/game-runtime.exe');
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const sourcePaths = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    executable,
    'schemas/native-audio-source.schema.json',
    'schemas/native-audio-voice-component.json',
    'docs/testing/R10-NATIVE-AUDIO-PROJECT-v1.json',
    'scripts/check-r10-native-audio-project.ts',
    'sdk/game-sdk/game-sdk.d.ts',
  ]),
];
const hashes = Object.fromEntries(
  sourcePaths.map((p) => [p, hash(readFileSync(p))]),
);
writeFileSync(join(output, 'inputs.json'), JSON.stringify(hashes, null, 2));
const fixture = JSON.parse(
  readFileSync(
    'fixtures/engine/runtime/audio-control-source.json',
    'utf8',
  ),
);
const wav = Buffer.alloc(2044);
wav.write('RIFF');
wav.writeUInt32LE(wav.length - 8, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24);
wav.writeUInt32LE(16000, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(2000, 40);
assert.equal(nativeAudioWaveMetadata(wav).frames, 1000);
assert.throws(() => nativeAudioWaveMetadata(wav.subarray(0, 43)));
// Exercise extended PCM GUID and inconsistent header rejection independently
// of the project cache; these are metadata tests, not codec output tests.
const extended = Buffer.alloc(wav.length + 24);
wav.copy(extended, 0, 0, 36);
extended.writeUInt32LE(extended.length - 8, 4);
extended.writeUInt32LE(40, 16);
extended.writeUInt16LE(65534, 20);
extended.writeUInt16LE(22, 36);
extended.writeUInt16LE(16, 38);
Buffer.from('0100000000001000800000aa00389b71', 'hex').copy(extended, 44);
wav.copy(extended, 60, 36);
assert.deepEqual(
  nativeAudioWaveMetadata(extended),
  nativeAudioWaveMetadata(wav),
);
const forgedGuid = Buffer.from(extended);
forgedGuid[59] ^= 1;
assert.throws(() => nativeAudioWaveMetadata(forgedGuid));
for (const offset of [28, 32, 40]) {
  const malformed = Buffer.from(wav);
  malformed[offset] ^= 1;
  assert.throws(() => nativeAudioWaveMetadata(malformed));
}
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const cases: unknown[] = [];
for (const preset of ['empty-2d', 'empty-3d', 'empty'] as const) {
  const { root } = manager.createProject({
    parentDirectory: output,
    directoryName: preset,
    name: 'Audio controls',
    preset,
    initializeGit: false,
  });
  const put = (p: string, value: unknown) =>
    writeFileSync(join(root, p), JSON.stringify(value));
  const manifest = JSON.parse(
    readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
  );
  if (preset === 'empty-2d') {
    manifest.version = 'game-project/6';
    manifest.prefabs = [];
  }
  manifest.audio = {
    version: 'native-scene-audio/1',
    source: 'assets/voices.json',
  };
  manifest.resource_catalog = 'assets/native-resources.json';
  manifest.modules = [{ id: 'module:audio', source: 'scripts/audio.ts' }];
  manifest.systems = fixture.systems;
  put('scripts/runtime.json', manifest);
  writeFileSync(
    join(root, 'scripts/audio.ts'),
    `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
if(ctx.tick===0)ctx.controlAudio!({voice:'voice:a',control:{op:'play',clip:'clip:tone',looping:true}});
if(ctx.tick===4)ctx.controlAudio!({voice:'voice:a',control:{op:'pause'}});
if(ctx.tick===10)ctx.controlAudio!({voice:'voice:a',control:{op:'resume'}});
ctx.setState({audio:ctx.readAudio!('voice:a'),tick:ctx.tick});}});`,
  );
  const scene = JSON.parse(readFileSync(join(root, manifest.scene), 'utf8'));
  scene.objects.push({
    id: 'actor:a',
    name: 'Audio voice',
    enabled: true,
    parentId: null,
    order: scene.objects.length,
    components: [
      {
        id: 'instance:audio',
        type: 'audio:voice',
        enabled: true,
        data: fixture.components[0][1].value,
      },
    ],
  });
  put(manifest.scene, scene);
  const bindings = {
    version: 'native-audio-bindings/1',
    buses: fixture.audio.buses,
    voices: fixture.audio.voices,
  };
  put('assets/voices.json', bindings);
  writeFileSync(join(root, 'assets/tone.wav'), wav);
  put('assets/native-resources.json', {
    version: 'native-resource-catalog/2',
    resources: [
      {
        id: 'clip:tone',
        kind: 'audio',
        projectPath: 'assets/tone.wav',
        sourceHash: hash(wav),
      },
    ],
  });
  const discovery = describeRuntimeSdk(root);
  for (const name of ['ctx.readAudio', 'ctx.controlAudio'])
    assert.equal(
      discovery.operations.find((op) => op.name === name)?.state,
      'available',
    );
  const definition = prepareNativeSessionDefinition(root);
  assert.deepEqual(definition.command.audio, fixture.audio);
  const session = await NativeProjectSession.open(root, executable);
  try {
    await session.advance(Array.from({ length: 8 }, () => []));
    const saved = await session.checkpoint();
    await session.advance(Array.from({ length: 8 }, () => []));
    const expected = await session.checkpoint();
    await session.restore(saved);
    await session.advance(Array.from({ length: 8 }, () => []));
    assert.deepEqual(await session.checkpoint(), expected);
    writeFileSync(
      join(output, `${preset}-checkpoint.json`),
      JSON.stringify(expected),
    );
  } finally {
    await session.close();
  }
  const exported = prepareNativePlayerPackage(
    root,
    { id: 'fixture:audio', name: 'Audio', version: '1' },
    manifest.scene,
    'test',
  );
  assert(JSON.stringify(exported.payload).includes('native-audio-controls/1'));
  assert(exported.reachability.assets.includes('assets/tone.wav'));
  const original = manifest.audio;
  delete manifest.audio;
  put('scripts/runtime.json', manifest);
  assert.throws(
    () => prepareNativeSessionDefinition(root),
    /Voice components require/,
  );
  assert.equal(
    describeRuntimeSdk(root).operations.find(
      (op) => op.name === 'ctx.controlAudio',
    )?.state,
    'requires-capability-selection',
  );
  manifest.audio = original;
  put('scripts/runtime.json', manifest);
  put('assets/voices.json', {
    ...bindings,
    voices: [...bindings.voices, ...bindings.voices],
  });
  assert.throws(
    () => prepareNativeSessionDefinition(root),
    /Voice binding set/,
  );
  put('assets/voices.json', bindings);
  const changed = Buffer.from(wav);
  changed[44] = 1;
  writeFileSync(join(root, 'assets/tone.wav'), changed);
  assert.throws(() => prepareNativeSessionDefinition(root));
  writeFileSync(join(root, 'assets/tone.wav'), wav);
  assert.deepEqual(
    prepareNativeSessionDefinition(root).command.audio,
    fixture.audio,
  );
  cases.push({
    preset,
    ticks: 16,
    restore: true,
    invalidCases: 3,
    package: true,
  });
  manager.closeProject();
}
for (const [path, expected] of Object.entries(hashes))
  assert.equal(hash(readFileSync(path)), expected);
assert.equal(cases.length, 3);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      result: 'PASS',
      cases,
      audibleOutput: false,
      performanceQualification: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ output, cases }));
