import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createAudio2PublicFixture } from '../engine/audio2-public-fixture.ts';
import { compileNativePlayerPackage } from '../../studio/compiler/native-player-package.ts';
import { validatePlayerPresentation } from '../../studio/presentation/player-preflight.ts';
import type { SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const receiptPath = process.argv[2]!;
const prior = JSON.parse(readFileSync(receiptPath, 'utf8'));
assert.equal(prior.status, 'PASS');
for (const [p, h] of Object.entries({ ...prior.hashes, ...prior.artifactHashes })) assert.equal(hashFile(p), h, p);
const observer = Object.keys(prior.artifactHashes).find(p => p.endsWith('wasapi-loopback-observer.exe'))!;
assert(observer);
const rust = verifiedRustRegression();
mkdirSync('artifacts/engine-product/N06', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N06/audio128-'));
const fixture = createAudio2PublicFixture(join(out, 'source'), 'audio');
const { root, scene, manifest, audio } = fixture;
const objects = scene.objects as SceneObjectDocument[];
const sample = objects.find(o => o.components.some(c => c.type === 'audio:voice'))!;
scene.objects = objects.filter(o => !o.components.some(c => c.type === 'audio:voice'));
manifest.systems[0].writable = manifest.systems[0].writable.filter((k: { object: string }) => !k.object.startsWith('fixture:voice-'));
audio.voices = Array.from({ length: 128 }, (_, i) => {
  const object = structuredClone(sample), voice = 'voice:capacity-' + String(i).padStart(3, '0');
  object.id = 'fixture:voice-' + i; object.name = voice; object.order = scene.objects.length;
  const component = object.components.find(c => c.type === 'audio:voice')!;
  Object.assign(component.data, { voiceId: voice, clipId: 'clip:tone-' + i % 4, busId: 'bus:master', volume: 0.00625 });
  scene.objects.push(object);
  const key = { object: object.id, component: component.id };
  manifest.systems[0].writable.push(key);
  return { id: voice, key, emitter: null };
});
const put = (path: string, value: unknown) => writeFileSync(join(root, path), typeof value === 'string' ? value : JSON.stringify(value, null, 2));
put(manifest.scene, scene); put('scripts/runtime.json', manifest); put('audio/voices.json', audio);
put('scripts/ui-audio.ts', `import {defineSystem} from '@aigame/sdk';
const voices=${JSON.stringify(audio.voices.map((v, i) => ({ id: v.id, clip: 'clip:tone-' + i % 4 })))} as const;
export const update=defineSystem({onFixedUpdate(ctx){if(ctx.tick===0)for(const voice of voices)ctx.controlAudio!({voice:voice.id,control:{op:'play',clip:voice.clip,looping:true}});}});
`);
const originalHelper = 'scripts/engine/check-r16-ordinary-audio2-process.py';
const original = readFileSync(originalHelper, 'utf8');
const anchor = "args = [binary, '--package', package, '--native-window-input-trace', '--audio-device-stdio']";
assert.equal(original.split(anchor).length, 2);
const helper = join(out, 'observe.py');
writeFileSync(helper, original.replace(anchor, anchor.slice(0, -1) + ", '--native-audio-cursor-trace']"));
const all = (p: string) => readdirSync(p, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const deps = await build({ entryPoints: [import.meta.filename], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const player = resolve('target/debug/ai-game-player.exe');
const artifacts: string[] = [helper];
const pkg = join(root, 'concurrency.player.json');
await runEngineGate('N06', 'engine-audio-concurrency-window/1', 'audio-concurrency-window', 'ORDINARY_SDK_128VOICE_DEFAULT_ENDPOINT_NOT_PERFORMANCE', [
  { id: 'ordinary-source-128-unique-voices-compile-and-independent-player-admission', run() {
    const compiled = compileNativePlayerPackage(root, { id: 'fixture:audio-capacity', name: 'Audio capacity', version: '1' }, manifest.scene, '0.4.0-preview.1', validatePlayerPresentation,
      { imageInspectorExecutable: player, uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') });
    writeFileSync(pkg, JSON.stringify(compiled.payload)); artifacts.push(pkg);
    const verified = spawnSync(player, ['--package', pkg, '--verify'], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    const log = join(out, 'verify.json'); writeFileSync(log, JSON.stringify(verified)); artifacts.push(log);
    assert.equal(verified.status, 0, verified.stdout + verified.stderr);
    assert.equal(new Set(audio.voices.map(v => v.id)).size, 128);
    return { package: pkg, voices: 128, clips: 4, perVoiceGain: 0.00625 };
  } },
  { id: 'actual-128-live-cursors-shared-tones-recovery-and-complete-retirement', run() {
    const destination = join(out, 'window');
    const args = [helper, player, pkg, destination, 'close', observer, 'audio'];
    const child = spawnSync('python', args, { encoding: 'utf8', windowsHide: true, timeout: 60000,
      env: { ...process.env, PYTHONPATH: resolve('scripts/engine') } });
    const log = join(out, 'process.json'); writeFileSync(log, JSON.stringify({ command: ['python', ...args], status: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr }));
    artifacts.push(log, ...all(destination));
    assert.equal(child.status, 0, child.stdout + child.stderr);
    const r = JSON.parse(readFileSync(join(destination, 'result.json'), 'utf8'));
    assert.equal(r.status, 'PASS'); assert.equal(r.cases.length, 6); assert.deepEqual(r.failures, []);
    const rows = readFileSync(join(destination, 'stdout.jsonl'), 'utf8').trim().split('\n').map(s => JSON.parse(s));
    const trace = rows.find(r => r.kind === 'native-audio-cursor-trace/1');
    assert(trace); assert.equal(trace.status, 'complete'); assert.equal(trace.retired, true); assert.equal(trace.truncated, false); assert.equal(trace.clockFailed, false);
    const live = new Set<string>(), voices = new Set<string>(); let peak = 0, starts = 0, stops = 0;
    for (const row of trace.records) {
      if (row.stage === 'device-start-accepted') { assert(!live.has(row.voice.id)); live.add(row.voice.id); voices.add(row.voice.id); starts++; }
      if (row.stage === 'device-stop-issued') { assert(live.delete(row.voice.id)); stops++; }
      if (row.stage === 'device-batch-committed') assert.equal(row.liveVoices, live.size);
      peak = Math.max(peak, live.size);
    }
    assert.equal(voices.size, 128); assert.equal(peak, 128); assert.equal(live.size, 0); assert.equal(starts, stops);
    return { receipt: join(destination, 'result.json'), traceRecords: trace.records.length, voices: voices.size, peak, starts, stops, loopback: r.loopback };
  } },
], [...new Set([receiptPath, observer, ...Object.keys(deps.metafile!.inputs), ...fixture.files, originalHelper,
  'scripts/engine/audio2_loopback_observer.py', 'docs/development/contracts/N06-AUDIO-CONCURRENCY.md', rust.report, ...Object.keys(rust.binaries)])], () => artifacts);
