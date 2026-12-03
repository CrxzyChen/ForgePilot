import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import type { R17Fixture, R17NativeState } from './r17-evidence-inputs.ts';

const fixturePath = process.argv[2]; assert(fixturePath);
const fixture = readJson<R17Fixture>(fixturePath); assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
const base = resolve('artifacts/engine-functional/r17-recording-selection'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
type Row = { preset: string; kind: string; root: string; status: string; before?: R17NativeState; after?: R17NativeState; sourceUnchanged?: boolean; logFilesUnchanged?: boolean; error?: {code: string; message: string} };
const rows: Row[] = [];
const call = async <T = R17NativeState>(registry: StudioCommandRegistry, command: string, input: Record<string, unknown> = {}): Promise<T> => (await registry.executeAsync(command, input)).data as T;
const guard = (s: R17NativeState) => ({ sessionId: s.sessionId, generation: s.generation, expectedTick: s.tick });
const errorCode = (e: unknown) => typeof e === 'object' && e !== null && 'code' in e ? String(e.code) : e instanceof Error ? e.name : 'ERROR';
const inputLogFiles = (root: string) => { const path = join(root, '.aigame/local/native-input-logs'); return existsSync(path) ? readdirSync(path) : []; };
const put = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
const preactor = join(out, 'preactor.json');
put(preactor, { identity: 'r17-native-recording-selection-control/1', actorsStarted: 0, fixture: fixturePath, fixtureSha256: hashFile(fixturePath), cases: ['default-persistence', 'selected-persistence', 'selected-manifest'], presets: ['2d', '3d', 'mixed'], seed: 1701, expectedRejectBeforePreviewReplacement: true, sourceWrites: 0, externalIoReplay: 'UNAVAILABLE', qualification: 'NOT_RUN', formalAdmission: false });

await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-recording-selection', 'NATIVE_INPUT_LOG_V1_SELECTION_ADMISSION_AND_EXISTING_PREVIEW_PRESERVATION_ONLY', fixture.presets.flatMap(seed => ['default-persistence', 'selected-persistence', 'selected-manifest'].map(kind => ({
  id: `${seed.preset}/${kind}`,
  async run() {
    const root = join(out, seed.preset, kind); cpSync(seed.root, root, { recursive: true });
    const manifest = readJson<Record<string, unknown>>(join(root, 'scripts/runtime.json'));
    const secondary = { ...manifest, seed: 1702, ...(kind === 'selected-persistence' ? { persistence: 'native-persistence-mailbox/2' } : {}) };
    put(join(root, 'scripts/secondary.json'), secondary);
    put(join(root, 'scripts/scenes.json'), { version: 'native-scene-catalog/1', scenes: { 'scene:secondary': { manifest: 'scripts/secondary.json' } } });
    const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: resolve('target/debug/game-runtime.exe'), playerExecutablePath: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') });
    const row: Row = { preset: seed.preset, kind, root, status: 'NOT_RUN' }; rows.push(row);
    try {
      let before = await call(registry, 'runtime.start', { ticks: 1, seed: 1701, continuous: false });
      if (kind === 'default-persistence') put(join(root, 'scripts/runtime.json'), { ...manifest, persistence: 'native-persistence-mailbox/2' });
      else {
        const switched = await call<{transition: {status: string}; summary: R17NativeState}>(registry, 'runtime.switch_scene', { ...guard(before), sceneId: 'scene:secondary' });
        assert.equal(switched.transition.status, 'switched'); before = switched.summary;
      }
      const fingerprint = workspaceFingerprint(root), logs = inputLogFiles(root);
      row.before = before;
      const expectedCode = kind === 'selected-manifest' ? 'NATIVE_INPUT_LOG_MANIFEST_UNAVAILABLE' : 'NATIVE_INPUT_LOG_PERSISTENCE_UNAVAILABLE';
      try { await assert.rejects(call(registry, 'runtime.restart', { ticks: 1, continuous: false, recordInputs: true }), (e: unknown) => errorCode(e) === expectedCode); }
      finally { row.after = await call(registry, 'runtime.read_state'); row.sourceUnchanged = workspaceFingerprint(root) === fingerprint; row.logFilesUnchanged = JSON.stringify(inputLogFiles(root)) === JSON.stringify(logs); }
      assert(row.after); assert.equal(row.after.sessionId, before.sessionId); assert.equal(row.after.generation, before.generation); assert.equal(row.after.tick, before.tick); assert.equal(row.after.status, 'paused');
      assert(row.sourceUnchanged && row.logFilesUnchanged);
      const resumed = await call(registry, 'runtime.advance_ticks', { ...guard(before), ticks: 1 }); assert.equal(resumed.tick, before.tick + 1);
      const ordinary = await call(registry, 'runtime.restart', { ticks: 1, continuous: false }); assert.notEqual(ordinary.sessionId, before.sessionId); assert.equal(ordinary.tick, 1); assert.equal(ordinary.nativeInputRecording, undefined);
      Object.assign(row, { status: 'PASS', expectedCode, preservedPreviewContinues: true, ordinaryRestartStillSupported: true });
      return row;
    } catch (e: unknown) { Object.assign(row, { status: 'FAIL', error: { code: errorCode(e), message: e instanceof Error ? e.message : String(e) } }); throw e; }
    finally { await call(registry, 'runtime.stop'); registry.dispose(); }
  },
}))), [...new Set([process.argv[1]!, fixturePath, preactor, 'docs/design/R17-NATIVE-INPUT-LOG-CONTRACT-v1.json', 'docs/design/R17-NATIVE-INPUT-LOG-SELECTION-CONTRACT-v1.json', 'schemas/native-input-log.schema.json', ...Object.keys(deps.metafile!.inputs), ...nativeRuntimeEvidenceSources(), 'target/debug/game-runtime.exe', 'target/debug/kernelctl.exe', 'target/debug/ai-game-player.exe', 'third-party/ai-game-sans-sc/AIGameSansSC.ttf', ...fixture.presets.flatMap(s => Object.keys(s.sourceHashes).map(p => join(s.root, p)))])], () => { const path = join(out, 'observations.json'); put(path, rows); return [path, preactor]; });
