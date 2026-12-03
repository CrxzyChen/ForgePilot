import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { build } from 'esbuild';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { StudioGameBuildService } from '../../studio/workspace/studio-game-build-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

import type { NativeComponentObservation, NativeObservationKey } from '../../studio/resource-validation/native-component-observation.ts';
import type { GameBuildReport } from '../../studio/workspace/studio-game-build-service.ts';

type Ref = { path: string; sha256: string };
type Counts = { gameplayObjects: number; animatedActors: number; materialParts: number; totalSceneObjects: number };
type Profile = { seeds: Array<{ preset: string; gate: Ref; observations: Ref }>; nativeBuild: string; nativeBuildSha256: string; ticks: number; processLimits: { timeoutMs: number; stdoutBytes: number } };
type NativeBuild = { status: string; sourceHashes: Record<string, string>; executables: Ref[] };
type Gate = { status: string; failures: unknown[]; skips: unknown[]; changedInputs: unknown[]; hashes: Record<string, string>; artifactHashes: Record<string, string> };
type Baseline = { root: string; counts: Counts; sourceHashes: Record<string, string>; selectedKeys: NativeObservationKey[]; sessions: Array<{ closed: boolean; committedTicks: number; observation: NativeComponentObservation }> };
type ProcessReceipt = { exitCode: number | null; signal: string | null; error: string | null; stdout: string; stderr: string; sourceUnavailable: boolean };
type Raw = { preset: string; counts: Counts; qualification: string; formalAdmission: boolean; reopenedComponents?: number; build?: GameBuildReport; process?: ProcessReceipt; sourceRestored?: boolean; selectedComponentParity?: number; allPlayerComponents?: number; sourceUnchanged?: boolean; error?: string };
type PlayerState = { status: string; tick: number; components: Array<[NativeObservationKey, NativeComponentObservation['components'][number]['component']]> };

const profilePath = process.argv[2] ?? 'docs/testing/R18-COMBINED-PORTABLE-BASELINE-v2.json';
const profile = readJson<Profile>(profilePath);
assert.equal(hashFile(profile.nativeBuild), profile.nativeBuildSha256);
const native = readJson<NativeBuild>(profile.nativeBuild);
assert.equal(native.status, 'PASS');
for (const [path, hash] of Object.entries(native.sourceHashes)) assert.equal(hashFile(path), hash, path);
for (const executable of native.executables) assert.equal(hashFile(executable.path), executable.sha256);
const player = resolve('target/debug/ai-game-player.exe');
const backend = { imageInspectorExecutable: player, uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') };
const base = resolve('artifacts/engine-functional/r18-combined-portable-baseline'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), artifacts: string[] = [];
const put = (name: string, value: unknown) => {
  const path = join(out, name); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); artifacts.push(path); return path;
};
const seeds = profile.seeds.map((seed) => {
  for (const ref of [seed.gate, seed.observations]) assert.equal(hashFile(ref.path), ref.sha256);
  const gate = readJson<Gate>(seed.gate.path), raw = readJson<Baseline>(seed.observations.path);
  assert.equal(gate.status, 'PASS'); assert.deepEqual(gate.failures, []); assert.deepEqual(gate.skips, []); assert.deepEqual(gate.changedInputs, []);
  for (const [path, hash] of Object.entries({ ...gate.hashes, ...gate.artifactHashes })) assert.equal(hashFile(path), hash, path);
  assert.deepEqual([raw.counts.gameplayObjects, raw.counts.animatedActors, raw.counts.materialParts], [1024, 32, 128]);
  assert(raw.sessions.every((session) => session.closed && session.committedTicks === 144));
  const source = join(out, seed.preset, 'source'); mkdirSync(source, { recursive: true });
  const copied: string[] = [];
  for (const [path, hash] of Object.entries(raw.sourceHashes)) {
    assert.equal(hashFile(path), hash);
    const target = resolve(source, relative(raw.root, path)); assert(target.startsWith(source + sep));
    mkdirSync(dirname(target), { recursive: true }); copyFileSync(path, target); assert.equal(hashFile(target), hash); copied.push(target);
  }
  return { ...seed, raw, source, copied };
});
const preactor = put('preactor.json', { profile, actorsStarted: 0, sources: seeds.map((seed) => ({ preset: seed.preset, root: seed.source, counts: seed.raw.counts })), qualification: 'NOT_RUN' });
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R18', 'r18-engine-qualification/1', 'P90-02-combined-portable-baseline', 'FULL_SCALE_PORTABLE_COMPONENT_BASELINE_NOT_FULL_JOURNEY_OR_QUALIFICATION', seeds.map((seed) => ({
  id: `P90-02-C2/${seed.preset}-saved-source-portable-parity`, async run() {
    const raw: Raw = { preset: seed.preset, counts: seed.raw.counts, qualification: 'NOT_RUN', formalAdmission: false };
    try {
      const definition = prepareNativeProjectDefinition(seed.source, undefined, backend);
      raw.reopenedComponents = definition.command.components.length;
      assert.equal(definition.command.animation!.bindings.length, 32);
      const built = await new StudioGameBuildService({ projectRoot: seed.source, runtimeExecutablePath: player, uiFontPath: backend.uiFontPath, engineVersion: '0.4.0-preview.1' }).execute('build.windows', { profile: 'development' });
      raw.build = built;
      assert(!Object.keys(built.files).some(path => /\.(?:ts|js|mjs|cjs)$/iu.test(path) || /(?:AGENTS|\.aigame|node_modules|electron)/iu.test(path)));
      const portable = join(out, seed.preset, 'portable'); cpSync(built.outputDirectory, portable, { recursive: true });
      for (const [path, hash] of Object.entries(built.files)) { assert.equal(hashFile(join(portable, path)), hash); artifacts.push(join(portable, path)); }
      const request = put(seed.preset + '-request.json', { ticks: profile.ticks, inputs: Array.from({ length: profile.ticks }, (_, tick) => ({ tick, action: 'input:neutral', value: tick % 5 })) });
      const observed = join(out, seed.preset + '-player.json'), cwd = join(out, seed.preset, 'empty-cwd'); mkdirSync(cwd);
      const hidden = seed.source + '-unavailable';
      assert(resolve(seed.source).startsWith(out + sep) && resolve(hidden).startsWith(out + sep));
      renameSync(seed.source, hidden);
      try {
        const child = spawnSync(join(portable, basename(built.executable)), ['--observe-runtime', observed, '--request', request], {
          cwd, windowsHide: true, timeout: profile.processLimits.timeoutMs, encoding: 'utf8', maxBuffer: profile.processLimits.stdoutBytes,
          env: { NODE_ENV: 'production', SystemRoot: process.env.SystemRoot!, WINDIR: process.env.WINDIR!, PATH: join(process.env.SystemRoot!, 'System32'), TEMP: cwd, TMP: cwd },
        });
        raw.process = { exitCode: child.status, signal: child.signal, error: child.error?.message ?? null, stdout: child.stdout, stderr: child.stderr, sourceUnavailable: !existsSync(seed.source) };
        assert.equal(child.status, 0, child.stderr); assert.equal(child.error, undefined); assert(raw.process.sourceUnavailable);
      } finally { renameSync(hidden, seed.source); raw.sourceRestored = existsSync(seed.source); }
      const observedState = readJson<PlayerState>(observed); artifacts.push(observed);
      assert.equal(observedState.status, 'completed'); assert.equal(observedState.tick, profile.ticks);
      const keyString = (key: NativeObservationKey) => key.object + '\0' + key.component;
      const actual = new Map(observedState.components.map(([key, value]) => [keyString(key), value]));
      assert.equal(actual.size, observedState.components.length);
      assert.equal(actual.size, definition.command.components.length);
      for (const entry of seed.raw.sessions[0].observation.components) assert.deepEqual(actual.get(keyString(entry.key)), entry.component, keyString(entry.key));
      for (const [path, hash] of Object.entries(seed.raw.sourceHashes)) {
        assert.equal(hashFile(path), hash); assert.equal(hashFile(join(seed.source, relative(seed.raw.root, path))), hash);
      }
      raw.selectedComponentParity = seed.raw.selectedKeys.length; raw.allPlayerComponents = actual.size; raw.sourceUnchanged = true;
      return { ...raw.counts, ticks: profile.ticks, selectedComponentParity: raw.selectedComponentParity, allPlayerComponents: actual.size, portableSourceUnavailable: true, sourceRestored: true, sourceUnchanged: true, renderAndPhysicalAudio: 'NOT_RUN' };
    } catch (error) { raw.error = error instanceof Error ? error.stack : String(error); throw error; }
    finally { put(seed.preset + '-observations.json', raw); }
  },
})), [profilePath, profile.nativeBuild, preactor, ...Object.keys(deps.metafile!.inputs), ...nativeRuntimeEvidenceSources(), ...native.executables.map((entry) => entry.path),
  ...seeds.flatMap((seed) => [seed.gate.path, seed.observations.path, ...Object.keys(seed.raw.sourceHashes), ...seed.copied])], () => artifacts);
