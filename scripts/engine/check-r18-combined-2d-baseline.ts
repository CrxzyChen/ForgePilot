import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createR18Combined2dFixture } from './r18-combined-2d-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import type { NativeComponentObservation, NativeObservationKey } from '../../studio/resource-validation/native-component-observation.ts';

type Profile = { round: string; nativeBuild: string; nativeBuildSha256: string; presets?: Array<'2d'>; firstExecutablePreset: '2d'; originalFixture: { presets: string[] }; baseline: { ticks: number; seed: number }; originalCases: Array<{ id: string; scenario: string; expected: string }> };
type NativeBuild = { status: string; sourceHashes: Record<string, string>; executables: Array<{ path: string; sha256: string }> };
type SessionRow = { batchSize: number; closed: boolean; committedTicks: number; observation?: NativeComponentObservation };
type Raw = { qualification: string; formalAdmission: boolean; sessions: SessionRow[]; root?: string; counts?: ReturnType<typeof createR18Combined2dFixture>['counts']; sourceHashes?: Record<string, string>; selectedKeys?: NativeObservationKey[]; error?: string };
type ObservedValue = { text: string; playing: boolean; clipId: string; position: { x: number; y: number }; tint: string; texture: string };

const profilePath = process.argv[2] ?? 'docs/testing/R18-COMBINED-BASELINE-v3.json';
const profile = readJson<Profile>(profilePath);
const presets: Array<'2d'> = profile.presets ?? [profile.firstExecutablePreset];
assert(presets.length > 0 && presets.every(preset => ['2d'].includes(preset)));
assert.equal(hashFile(profile.nativeBuild), profile.nativeBuildSha256);
const native = readJson<NativeBuild>(profile.nativeBuild);
assert.equal(native.status, 'PASS');
for (const [path, hash] of Object.entries(native.sourceHashes)) assert.equal(hashFile(path), hash, path);
for (const executable of native.executables) assert.equal(hashFile(executable.path), executable.sha256);
const base = resolve('artifacts/engine-functional/r18-combined-baseline');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const artifacts: string[] = [];
const put = (name: string, value: unknown) => {
  const path = join(out, name);
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  artifacts.push(path);
};
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
put('preactor.json', { profile, actorsStarted: 0, otherPresets: Object.fromEntries(profile.originalFixture.presets.filter((preset: string) => !presets.includes(preset as '2d')).map((preset: string) => [preset, 'NOT_IMPLEMENTED'])), formalAdmission: false });
const result = await runEngineGate('R18', profile.round, 'P90-02-combined-baseline', 'FULL_SCALE_SELECTED_COMPOSITION_BASELINE_NOT_FULL_CONTRACT_OR_QUALIFICATION', presets.map(preset => ({
  id: `P90-02-C1/${preset}-full-scale-composition-and-batch-reference`, async run() {
    const raw: Raw = { qualification: 'NOT_RUN', formalAdmission: false, sessions: [] };
    try {
      const fixture = createR18Combined2dFixture(join(out, 'fixture', preset));
      raw.root = fixture.root; raw.counts = fixture.counts;
      assert.equal(fixture.scene.space, preset);
      raw.sourceHashes = Object.fromEntries(fixture.files.map(path => [path, hashFile(path)]));
      const actorComponents = new Set(['instance:t', 'instance:clock', 'instance:controller', 'instance:root']);
      const keys = fixture.definition.command.components.map(([key]) => key).filter(key => key.object.startsWith('fixture:') || (key.object.startsWith('actor:') && actorComponents.has(key.component)) || (key.object.startsWith('part:') && key.component === 'instance:sprite'));
      assert(keys.length <= 256);
      raw.selectedKeys = keys;
      const frames = Array.from({ length: profile.baseline.ticks }, (_, tick) => [{ action: 'input:neutral', phase: 'value' as const, value: tick % 5 }]);
      for (const batchSize of [1, 8]) {
        const session = await NativeProjectSession.open(fixture.root, resolve('target/debug/game-runtime.exe'), { seed: profile.baseline.seed, observe: false, render: false, compilerBackend: { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') } });
        const row: SessionRow = { batchSize, closed: false, committedTicks: 0 }; raw.sessions.push(row);
        try {
          for (let start = 0; start < frames.length; start += batchSize) {
            const advanced = await session.advance(frames.slice(start, start + batchSize));
            assert.equal(advanced.failure, null, JSON.stringify(advanced.failure));
            row.committedTicks += frames.slice(start, start + batchSize).length;
          }
          row.observation = await session.observeNative(keys);
          assert.equal(row.observation.tick, profile.baseline.ticks);
          assert.equal(row.observation.failed, false);
          const get = (object: string, component: string) => row.observation!.components.find(entry => entry.key.object === object && entry.key.component === component)!.component!.value as ObservedValue;
          assert.equal(get('fixture:ui', 'fixture:ui-state').text, 'Combined 143');
          assert.equal(get('fixture:voice', 'fixture:voice').playing, true);
          for (let actor = 0; actor < 32; actor++) {
            assert.equal(get('actor:' + actor, 'instance:clock').clipId, 'clip:walk');
            const position = get('actor:' + actor, 'instance:t').position;
            assert(Number.isFinite(position.x) && position.x > (actor % 8) * 3 - 10.5);
            assert.equal(position.y, Math.floor(actor / 8) * 3 - 4.5);
            for (let part = 0; part < 4; part++) {
              const sprite = get('part:' + actor + '-' + part, 'instance:sprite');
              assert.equal(sprite.tint, '#80ffffff');
              assert.equal(sprite.texture, 'image:combined-' + part);
            }
          }
          assert(get('fixture:body', 'fixture:body-transform').position.x > 0);
        } finally { await session.close(); row.closed = true; }
      }
      const { session: firstSession, ...firstObservation } = raw.sessions[0].observation!;
      const { session: secondSession, ...secondObservation } = raw.sessions[1].observation!;
      assert.notEqual(firstSession, secondSession);
      assert.deepEqual(firstObservation, secondObservation);
      assert(Object.entries(raw.sourceHashes).every(([path, hash]) => hashFile(path) === hash));
      artifacts.push(...fixture.files);
      return { ...fixture.counts, singleAndBatchCommittedTicks: 288, componentParity: true, uiAudioPhysicsAnd32ClockDrivenActors: true, materialPartMutations: 128, otherPresets: 'NOT_EXECUTED_BY_THIS_RUN', qualification: 'NOT_RUN' };
    } catch (error) { raw.error = error instanceof Error ? error.stack : String(error); throw error; }
    finally { put(preset + '-observations.json', raw); }
  },
})), [process.argv[1]!, profilePath, profile.nativeBuild, ...Object.keys(deps.metafile!.inputs), ...nativeRuntimeEvidenceSources(), ...native.executables.map(executable => executable.path)], () => artifacts);
put('original-case-baseline.json', { originalCases: profile.originalCases.map(entry => ({ ...entry, status: 'NOT_RUN' })), scopedExecution: result.output, presets: Object.fromEntries(profile.originalFixture.presets.map((preset: string) => [preset, result.report.cases.find(entry => entry.id.includes('/' + preset + '-'))?.status ?? 'NOT_IMPLEMENTED'])), formalAdmission: false, qualification: 'NOT_RUN', note: 'Selected composition probes do not complete the full contract, any original case, or the 600+3600-frame/60-minute qualification.' });
