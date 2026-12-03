import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createR18CombinedFixture } from './r18-combined-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath = process.argv[2] ?? 'docs/testing/R18-COMBINED-BASELINE-v1.json';
const profile = readJson<any>(profilePath);
const presets: Array<'3d' | 'mixed'> = profile.presets ?? [profile.firstExecutablePreset];
assert(presets.length > 0 && presets.every(preset => ['3d', 'mixed'].includes(preset)));
assert.equal(hashFile(profile.nativeBuild), profile.nativeBuildSha256);
const native = readJson<any>(profile.nativeBuild);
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
put('preactor.json', { profile, actorsStarted: 0, otherPresets: Object.fromEntries(profile.originalFixture.presets.filter((preset: string) => !presets.includes(preset as '3d' | 'mixed')).map((preset: string) => [preset, 'NOT_IMPLEMENTED'])), formalAdmission: false });
const result = await runEngineGate('R18', profile.round, 'P90-02-combined-baseline', 'FULL_SCALE_SELECTED_COMPOSITION_BASELINE_NOT_FULL_CONTRACT_OR_QUALIFICATION', presets.map(preset => ({
  id: `P90-02-C1/${preset}-full-scale-composition-and-batch-reference`, async run() {
    const raw: any = { qualification: 'NOT_RUN', formalAdmission: false, sessions: [] };
    try {
      const fixture = createR18CombinedFixture(join(out, 'fixture', preset), preset);
      raw.root = fixture.root; raw.counts = fixture.counts;
      assert.equal(fixture.scene.space, preset);
      if (preset === 'mixed') {
        assert(fixture.scene.objects.some(object => object.components.some(component => component.type === 'render:camera2d')));
        assert(fixture.scene.objects.some(object => object.components.some(component => component.type === 'render:shape2d')));
      }
      raw.sourceHashes = Object.fromEntries(fixture.files.map(path => [path, hashFile(path)]));
      const actorComponents = new Set(['instance:t', 'instance:clock', 'instance:controller', 'instance:root']);
      const keys = fixture.definition.command.components.map(([key]) => key).filter(key => key.object.startsWith('fixture:') || (key.object.startsWith('actor:') && actorComponents.has(key.component)));
      assert(keys.length <= 256);
      raw.selectedKeys = keys;
      const frames = Array.from({ length: profile.baseline.ticks }, (_, tick) => [{ action: 'input:neutral', phase: 'value' as const, value: tick % 5 }]);
      for (const batchSize of [1, 8]) {
        const session = await NativeProjectSession.open(fixture.root, resolve('target/debug/game-runtime.exe'), { seed: profile.baseline.seed, observe: false, render: false, compilerBackend: { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') } });
        const row: any = { batchSize, closed: false, committedTicks: 0 }; raw.sessions.push(row);
        try {
          for (let start = 0; start < frames.length; start += batchSize) {
            const advanced = await session.advance(frames.slice(start, start + batchSize));
            assert.equal(advanced.failure, null, JSON.stringify(advanced.failure));
            row.committedTicks += frames.slice(start, start + batchSize).length;
          }
          row.observation = await session.observeNative(keys);
          assert.equal(row.observation.tick, profile.baseline.ticks);
          assert.equal(row.observation.failed, false);
          const get = (object: string, component: string) => row.observation.components.find((entry: any) => entry.key.object === object && entry.key.component === component).component.value;
          assert.equal(get('fixture:ui', 'fixture:ui-state').text, 'Combined 143');
          assert.equal(get('fixture:voice', 'fixture:voice').playing, true);
          for (let actor = 0; actor < 32; actor++) assert.equal(get('actor:' + actor, 'instance:controller').stateId, 'state:walk');
        } finally { await session.close(); row.closed = true; }
      }
      const { session: firstSession, ...firstObservation } = raw.sessions[0].observation;
      const { session: secondSession, ...secondObservation } = raw.sessions[1].observation;
      assert.notEqual(firstSession, secondSession);
      assert.deepEqual(firstObservation, secondObservation);
      assert(Object.entries(raw.sourceHashes).every(([path, hash]) => hashFile(path) === hash));
      artifacts.push(...fixture.files);
      return { ...fixture.counts, singleAndBatchCommittedTicks: 288, componentParity: true, uiAudioAnd32ControllerTransitions: true, otherPresets: 'NOT_IMPLEMENTED', qualification: 'NOT_RUN' };
    } catch (error) { raw.error = error instanceof Error ? error.stack : String(error); throw error; }
    finally { put(preset + '-observations.json', raw); }
  },
})), [process.argv[1]!, profilePath, profile.nativeBuild, ...Object.keys(deps.metafile!.inputs), ...nativeRuntimeEvidenceSources(), ...native.executables.map((executable: any) => executable.path)], () => artifacts);
put('original-case-baseline.json', { originalCases: profile.originalCases.map((entry: any) => ({ ...entry, status: 'NOT_RUN' })), scopedExecution: result.output, presets: Object.fromEntries(profile.originalFixture.presets.map((preset: string) => [preset, result.report.cases.find(entry => entry.id.includes('/' + preset + '-'))?.status ?? 'NOT_IMPLEMENTED'])), formalAdmission: false, qualification: 'NOT_RUN', note: 'Selected composition probes do not complete the full contract, any original case, or the 600+3600-frame/60-minute qualification.' });
