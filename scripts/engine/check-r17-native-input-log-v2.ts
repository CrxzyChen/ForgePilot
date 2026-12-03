import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { NativeInputRecording } from '../../studio/runtime-host/native-input-recording.ts';
import { runtimeProjectRevision } from '../../studio/runtime-host/runtime-input-log.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath = process.argv[2]; assert(fixturePath); const fixture = readJson<any>(fixturePath); assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
const base = resolve('artifacts/engine-functional/r17-native-input-log'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const rows: any[] = [];
const open = (seed: any, name: string) => { const root = join(out, seed.preset, name); cpSync(seed.root, root, { recursive: true }); const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: resolve('target/debug/game-runtime.exe'), playerExecutablePath: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') }); return { root, registry }; };
const call = async (registry: StudioCommandRegistry, command: string, input: any = {}): Promise<any> => (await registry.executeAsync(command, input)).data;
const guard = (s: any) => ({ sessionId: s.sessionId, generation: s.generation, expectedTick: s.tick });
const logPath = (root: string, id: string) => join(root, '.aigame/local/native-input-logs', id.slice('native-input-log:'.length) + '.json');
const preactor = join(out, 'preactor.json'); writeFileSync(preactor, JSON.stringify({ actorsStarted: 0, fixture: fixturePath, fixtureSha256: hashFile(fixturePath), seed: 1701, ticks: 24, committedInputs: 23, initialTick: 'empty', subsequentValues: 'tick%5', limits: { ticks: 3600, inputs: 4096, bytes: 4194304 }, fullHistory: 0, formalAdmission: false }, null, 2) + '\n');

await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-native-input-log', 'CURRENT_NATIVE_RECORD_EXPORT_REPLAY_ONLY_NOT_SOLVER_IO_PLAYER_OR_FORMAL_ROUND_ACCEPTANCE', [
  { id: 'P88-02-C1/live-human-mcp-complete-recipe-and-independent-replay', async run() {
    for (const seed of fixture.presets) {
      const human = open(seed, 'human'), ai = open(seed, 'ai'), client = nativeMcpClient(ai.root);
      try {
        const humanBefore = workspaceFingerprint(human.root), aiBefore = workspaceFingerprint(ai.root);
        let hs = await call(human.registry, 'runtime.start', { ticks: 1, seed: 1701, continuous: false, recordInputs: true });
        let as: any = await client.call('runtime.run', { ticks: 1, seed: 1701, continuous: false, recordInputs: true });
        for (let tick = 1; tick < 24; tick++) {
          human.registry.execute('runtime.input', { action: 'input:neutral', value: tick % 5, source: 'automation' });
          await client.call('runtime.input', { action: 'input:neutral', value: tick % 5, source: 'automation' });
          hs = await call(human.registry, 'runtime.advance_ticks', { ...guard(hs), ticks: 1 });
          as = await client.call('runtime.advance_ticks', { ...guard(as), ticks: 1 });
        }
        const hl = await call(human.registry, 'runtime.export_input_log', guard(hs)); const al: any = await client.call('runtime.export_input_log', guard(as));
        assert.equal(hl.ticks, 24); assert.equal(hl.inputs, 23); assert.equal(hl.inputLogId, al.inputLogId); assert.equal(hl.comparison, 'NOT_RUN'); assert.equal(hl.fullHistoryRetained, 0);
        const hRecipe = readJson<any>(logPath(human.root, hl.inputLogId)); assert.deepEqual(hRecipe, readJson<any>(logPath(ai.root, al.inputLogId))); assert.deepEqual(hRecipe.recipe.inputs.map((r: any) => r.tick), Array.from({ length: 23 }, (_, i) => i + 1));
        const hr = await call(human.registry, 'runtime.run_replay', { inputLogId: hl.inputLogId }); const ar: any = await client.call('replay.run', { inputLogId: al.inputLogId });
        assert.equal(hr.status, 'completed'); assert.equal(hr.passed, false); assert.equal(ar.status, 'completed'); assert.deepEqual(hr.hashes, ar.hashes);
        const after = await call(human.registry, 'runtime.read_state'); const aiAfter: any = await client.call('runtime.read_state', {}); assert.equal(after.sessionId, hs.sessionId); assert.equal(after.tick, hs.tick); assert.equal(aiAfter.sessionId, as.sessionId); assert.equal(aiAfter.tick, as.tick);
        assert.equal(workspaceFingerprint(human.root), humanBefore); assert.equal(workspaceFingerprint(ai.root), aiBefore);
        rows.push({ preset: seed.preset, human: hl, ai: al, recipe: hRecipe, humanReplay: hr, aiReplay: ar, livePreviewIdentitiesPreserved: true, sourceWrites: 0 });
      } finally { await call(human.registry, 'runtime.stop'); human.registry.dispose(); ai.registry.dispose(); await client.call('runtime.stop', {}); await client.close(); }
    }
    return { liveSessions: 6, liveTicks: 144, committedInputs: 138, exportedRecipes: 6, contentIdsMatch: 3, independentReplayTicks: 144, currentPreviewPreserved: true };
  } },
  { id: 'P88-02-C2/log-tamper-pending-input-and-overflow', async run() {
    for (const seed of fixture.presets) {
      const actor = open(seed, 'negative');
      try {
        const s = await call(actor.registry, 'runtime.start', { ticks: 1, continuous: false, recordInputs: true });
        actor.registry.execute('runtime.input', { action: 'input:neutral', value: 1, source: 'automation' }); await assert.rejects(call(actor.registry, 'runtime.export_input_log', guard(s)), (e: any) => e.code === 'NATIVE_INPUT_LOG_NOT_QUIESCENT');
        const next = await call(actor.registry, 'runtime.advance_ticks', { ...guard(s), ticks: 1 }); const log = await call(actor.registry, 'runtime.export_input_log', guard(next)); const path = logPath(actor.root, log.inputLogId); const bytes = readFileSync(path); writeFileSync(path, Buffer.concat([bytes, Buffer.from(' ')])); await assert.rejects(call(actor.registry, 'runtime.run_replay', { inputLogId: log.inputLogId }), (e: any) => e.code === 'NATIVE_INPUT_LOG_TAMPERED'); writeFileSync(path, bytes);
        const recording = new NativeInputRecording(runtimeProjectRevision(actor.root)); recording.commit(0, Array.from({ length: 3600 }, () => []), 3600); recording.commit(3600, [[]], 1); assert.equal(recording.summary().reason, 'TICK_LIMIT'); assert.equal(recording.summary().inputs, 0); assert.throws(() => recording.export(actor.root, 'scenes/main.game.json', 1701, 3601), (e: any) => e.code === 'NATIVE_INPUT_LOG_UNAVAILABLE');
        const inputLimit = new NativeInputRecording(runtimeProjectRevision(actor.root)); for (let tick = 0; tick < 17; tick++) inputLimit.commit(tick, [Array.from({ length: 256 }, () => ({ action: 'input:neutral', phase: 'value' as const, value: 1 }))], 1); assert.equal(inputLimit.summary().reason, 'INPUT_LIMIT'); assert.equal(inputLimit.summary().inputs, 0); rows.push({ preset: seed.preset, pendingRejected: true, tamperRejected: true, tickOverflowReleased: true, inputOverflowReleased: true, boundedConsumerControls: 'Direct production consumer; default Tick cost not qualified' });
      } finally { await call(actor.registry, 'runtime.stop'); actor.registry.dispose(); }
    }
    return { pendingRejects: 3, byteTamperRejects: 3, realConsumerTickOverflows: 3, realConsumerInputOverflows: 3, failedExportWrites: 0 };
  } },
  { id: 'P88-02-C3/source-conflict-stop-and-stale-generation', async run() {
    for (const seed of fixture.presets) {
      const actor = open(seed, 'lifecycle');
      try {
        const first = await call(actor.registry, 'runtime.start', { ticks: 1, continuous: false, recordInputs: true }); const log = await call(actor.registry, 'runtime.export_input_log', guard(first)); const script = join(actor.root, 'scripts/neutral.ts'), before = readFileSync(script); writeFileSync(script, Buffer.concat([before, Buffer.from('\n// Local rule change.\n')]));
        await assert.rejects(call(actor.registry, 'runtime.export_input_log', guard(first)), (e: any) => e.code === 'NATIVE_INPUT_LOG_REVISION_CONFLICT'); await assert.rejects(call(actor.registry, 'runtime.run_replay', { inputLogId: log.inputLogId }), (e: any) => e.code === 'NATIVE_INPUT_LOG_REVISION_CONFLICT'); writeFileSync(script, before);
        await call(actor.registry, 'runtime.stop'); const next = await call(actor.registry, 'runtime.start', { ticks: 1, continuous: false, recordInputs: true }); assert.notEqual(first.sessionId, next.sessionId); await assert.rejects(call(actor.registry, 'runtime.export_input_log', guard(first)), (e: any) => e.code === 'RUNTIME_CHECKPOINT_CONFLICT'); assert.equal((await call(actor.registry, 'runtime.export_input_log', guard(next))).ticks, 1); rows.push({ preset: seed.preset, revisionConflicts: 2, staleExportRejected: true, freshRecordingHasOnlyFreshTicks: true });
      } finally { await call(actor.registry, 'runtime.stop'); actor.registry.dispose(); }
    }
    return { revisionConflicts: 6, staleSessionRejects: 3, laterFreshRecordings: 3 };
  } },
  { id: 'P88-02-C4/ordinary-default-recording-disabled', async run() {
    for (const seed of fixture.presets) { const actor = open(seed, 'default'); try { const s = await call(actor.registry, 'runtime.start', { ticks: 1, continuous: false }); assert.equal(s.nativeInputRecording, undefined); await assert.rejects(call(actor.registry, 'runtime.export_input_log', guard(s)), (e: any) => e.code === 'NATIVE_INPUT_LOG_NOT_RECORDING'); rows.push({ preset: seed.preset, ordinaryStart: s, recording: 'DISABLED', completeInputHistoryRetained: 0 }); } finally { await call(actor.registry, 'runtime.stop'); actor.registry.dispose(); } }
    return { ordinaryDefaultSessions: 3, explicitDisabledExportRejects: 3, defaultCompleteRecipeRetention: 0, wholeMemoryQualification: 'NOT_RUN' };
  } },
  { id: 'P88-02-C2/live-overflow-and-failed-session-export-unavailable', async run() {
    const actor = open(fixture.presets[0], 'actual-overflow');
    try {
      let state = await call(actor.registry, 'runtime.start', { ticks: 1, continuous: false, recordInputs: true });
      for (let i = 0; i < 450; i++) state = await call(actor.registry, 'runtime.advance_ticks', { ...guard(state), ticks: 8 });
      assert.equal(state.tick, 3601); assert.equal(state.nativeInputRecording.status, 'unavailable'); assert.equal(state.nativeInputRecording.reason, 'TICK_LIMIT'); assert.equal(state.nativeInputRecording.inputs, 0); assert.equal(state.status, 'paused');
      await assert.rejects(call(actor.registry, 'runtime.export_input_log', guard(state)), (e: any) => e.code === 'NATIVE_INPUT_LOG_UNAVAILABLE');
      const resumed = await call(actor.registry, 'runtime.advance_ticks', { ...guard(state), ticks: 1 }); assert.equal(resumed.tick, 3602);
      await call(actor.registry, 'runtime.stop');
      writeFileSync(join(actor.root, 'scripts/neutral.ts'), "import {defineSystem} from '@aigame/sdk';\nexport const update=defineSystem({onFixedUpdate(){throw Error('NEUTRAL_RECORDING_SCRIPT_FAILURE');}});\n");
      await call(actor.registry, 'runtime.start', { ticks: 1, continuous: false, recordInputs: true });
      const failed = await call(actor.registry, 'runtime.read_state'); assert.equal(failed.status, 'failed'); await assert.rejects(call(actor.registry, 'runtime.export_input_log', guard(failed)));
      rows.push({ preset: fixture.presets[0].preset, actualOverflow: state, afterOverflowSimulationContinues: resumed.tick, failedSession: failed, failedExportRejected: true });
      return { actualOrderedTicks: 3602, actualLiveOverflow: true, noSimulationStopOnRecordingLimit: true, failedExportRejected: true };
    } finally { await call(actor.registry, 'runtime.stop'); actor.registry.dispose(); }
  } },
], [...new Set([process.argv[1]!, fixturePath, preactor, 'docs/design/R17-NATIVE-INPUT-LOG-CONTRACT-v1.json', 'schemas/native-input-log.schema.json', ...Object.keys(deps.metafile!.inputs), ...nativeRuntimeEvidenceSources(), 'target/debug/game-runtime.exe', 'target/debug/kernelctl.exe', 'target/debug/ai-game-player.exe', 'third-party/ai-game-sans-sc/AIGameSansSC.ttf', ...fixture.presets.flatMap((s: any) => Object.keys(s.sourceHashes).map(p => join(s.root, p)))])], () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify(rows, null, 2) + '\n'); return [path, preactor]; });
