import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { prepareNativeReplayAdmission, assertNativeReplayAdmissionCurrent } from '../../studio/workspace/native-replay-admission.ts';
import { nativeDefinitionWork, prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { hashFile, readJson, runEngineGate, type EngineCase } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
type Seed = { preset: string; root: string; sourceHashes: Record<string, string> };
type Scene = { objects: Array<{ components: Array<{ id: string; data: { text: string } }> }> };
const contractPath = 'docs/design/R17-REPLAY-DEFINITION-REUSE-v1.json';
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson<{ presets: Seed[] }>(fixturePath);
const base = resolve('artifacts/engine-functional/r17-replay-definition-reuse'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), rows: unknown[] = [];
const backend = { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') };
const sources = [process.argv[1]!, contractPath, fixturePath, backend.imageInspectorExecutable, backend.uiFontPath];
const projects = fixture.presets.map(seed => {
  const root = join(out, seed.preset); mkdirSync(root);
  for (const [p, h] of Object.entries(seed.sourceHashes)) {
    assert.equal(hashFile(join(seed.root, p)), h); sources.push(join(seed.root, p));
    const target = join(root, p); mkdirSync(dirname(target), { recursive: true }); copyFileSync(join(seed.root, p), target);
  }
  mkdirSync(join(root, 'replays'), { recursive: true });
  const recipe = join(root, 'replays/probe.input.json');
  writeFileSync(recipe, JSON.stringify({ version: 'native-project-replay/1', seed: 1701, ticks: 24, inputs: [] }) + '\n'); sources.push(recipe);
  return { ...seed, root };
});
const recipe = 'replays/probe.input.json';
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
sources.push(...Object.keys(deps.metafile!.inputs));
const cases: EngineCase[] = projects.flatMap(p => [
  { id: `${p.preset}/stable-admission-and-check-reuse`, run() {
    const before = nativeDefinitionWork(), times: number[] = [];
    const begin = performance.now(), admitted = prepareNativeReplayAdmission(p.root, recipe, backend); times.push(performance.now() - begin);
    const first = nativeDefinitionWork();
    for (let i = 0; i < 3; i++) {
      const start = performance.now(); assertNativeReplayAdmissionCurrent(p.root, recipe, admitted, backend);
      const next = prepareNativeReplayAdmission(p.root, recipe, backend); assert.deepEqual(next.project.command, admitted.project.command);
      times.push(performance.now() - start);
    }
    const after = nativeDefinitionWork(); rows.push({ preset: p.preset, before, first, after, times });
    assert.equal(first.loads - before.loads, 1, 'Admission did not use the validated bounded definition owner');
    assert.equal(after.loads, first.loads, 'Unchanged replay repeatedly loaded a definition');
    assert.equal(after.hits - first.hits, 6); assert(after.chargedBytes <= 8388608 && after.entries <= 4);
    return { coldLoads: 1, subsequentHits: 6, capacityUnchanged: true };
  } },
  { id: `${p.preset}/content-not-mtime-invalidation`, run() {
    const original = prepareNativeReplayAdmission(p.root, recipe, backend);
    const path = join(p.root, 'scenes/main.game.json'), bytes = readFileSync(path), info = statSync(path);
    const scene = JSON.parse(bytes.toString('utf8')) as Scene;
    const ui = scene.objects.flatMap(o => o.components).find(c => c.id === 'fixture:ui-state')!;
    const oldText = ui.data.text; assert(oldText.length > 0); ui.data.text = oldText.slice(0, -1) + (oldText.endsWith('9') ? '8' : '9');
    const changed = Buffer.from(JSON.stringify(scene, null, 2) + '\n'); assert.equal(changed.length, bytes.length);
    try {
      writeFileSync(path, changed); utimesSync(path, info.atime, info.mtime);
      assert.throws(() => assertNativeReplayAdmissionCurrent(p.root, recipe, original, backend), { code: 'NATIVE_REPLAY_SOURCE_CHANGED' });
      assert.notEqual(prepareNativeReplayAdmission(p.root, recipe, backend).project.command.project_revision, original.project.command.project_revision);
    } finally { writeFileSync(path, bytes); utimesSync(path, info.atime, info.mtime); }
    assertNativeReplayAdmissionCurrent(p.root, recipe, original, backend);
    const audio = join(p.root, Object.keys(p.sourceHashes).find(f => f.endsWith('.wav'))!);
    const sound = readFileSync(audio), soundInfo = statSync(audio), corrupted = Buffer.from(sound); corrupted[corrupted.length - 1]! ^= 1;
    try {
      writeFileSync(audio, corrupted); utimesSync(audio, soundInfo.atime, soundInfo.mtime);
      assert.throws(() => assertNativeReplayAdmissionCurrent(p.root, recipe, original, backend), { code: 'NATIVE_RESOURCE_HASH_MISMATCH' });
    } finally { writeFileSync(audio, sound); utimesSync(audio, soundInfo.atime, soundInfo.mtime); }
    assertNativeReplayAdmissionCurrent(p.root, recipe, original, backend);
    for (const [file, hash] of Object.entries(p.sourceHashes)) assert.equal(hashFile(join(p.root, file)), hash);
    rows.push({ preset: p.preset, sceneHash: hashFile(path), audioHash: hashFile(audio), sameLength: true, restoredMtime: true, exactRestoration: true });
    return { sameLengthSceneRejected: true, sameLengthAudioRejected: true, exactRestoration: true };
  } },
]);
cases.push({ id: 'public-definition-copy-remains-mutable', run() {
  const a = prepareNativeProjectDefinition(projects[0].root, undefined, backend), b = prepareNativeProjectDefinition(projects[0].root, undefined, backend);
  const seed = b.command.seed; a.command.seed = seed + 1; assert.equal(b.command.seed, seed);
  assert.equal(prepareNativeReplayAdmission(projects[0].root, recipe, backend).project.command.seed, seed);
  return { independentMutablePublicReturn: true };
} });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-replay-definition-reuse', baseline ? 'BASELINE' : 'CURRENT_REPLAY_DEFINITION_REUSE_ONLY', cases,
  [...new Set(sources)], () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify(rows, null, 2) + '\n'); return [path]; });
