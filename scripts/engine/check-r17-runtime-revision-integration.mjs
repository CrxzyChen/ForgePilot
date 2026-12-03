import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { envelopeClient } from './r17-launcher-envelope-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath = process.argv[2] ?? 'docs/testing/R17-RUNTIME-REVISION-INTEGRATION-v1.json', profile = readJson(profilePath);
const fixture = readJson(profile.fixture), prepared = readJson(profile.preparedDelivery);
for (const [path, hash] of Object.entries({ ...prepared.sources, ...prepared.copied, ...prepared.hashes })) assert.equal(hashFile(path), hash, path);
const base = resolve('artifacts/engine-functional/r17-runtime-revision-integration'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), artifacts = [];
const put = (name, value) => { const path = join(out, name); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); artifacts.push(path); return path; };
const guard = state => ({ sessionId: state.sessionId, generation: state.generation, expectedTick: state.tick });
const components = [{ object: 'fixture:ui', component: 'fixture:ui-state' }, { object: 'fixture:audio', component: 'fixture:audio-bus' }];
const deps = await build({ entryPoints: [process.argv[1], 'studio/workspace/runtime-session-worker.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, outdir: join(out, 'unused'), logLevel: 'silent' });
const cases = fixture.presets.flatMap(seed => ['studio', 'mcp'].map(host => ({ id: `P89-01/${seed.preset}/${host}/resource-and-source-revision`, async run() {
  const label = seed.preset + '-' + host, root = join(out, label); mkdirSync(root);
  for (const [path, hash] of Object.entries(seed.sourceHashes)) { assert.equal(hashFile(join(seed.root, path)), hash); mkdirSync(dirname(join(root, path)), { recursive: true }); copyFileSync(join(seed.root, path), join(root, path)); }
  const registry = host === 'studio' ? new StudioCommandRegistry({ projectRoot: root, kernelCliPath: join(prepared.applicationRoot, 'bin/kernelctl.exe'), worldRuntimePath: join(prepared.applicationRoot, 'bin/game-runtime.exe'), playerExecutablePath: join(prepared.applicationRoot, 'bin/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') }) : null;
  const transcript = join(out, label + '.jsonl'), client = host === 'mcp' ? envelopeClient(root, transcript, prepared) : null;
  const raw = { preset: seed.preset, host, root, requests: [], qualification: 'NOT_RUN', formalAdmission: false }; let id = 0;
  const call = async (command, args = {}, code) => {
    let result, error;
    if (client) { const reply = await client.call(command === 'runtime.start' ? 'runtime.run' : command === 'runtime.run_replay' ? 'replay.run' : command, args, ++id); result = reply.result.structuredContent; if (reply.result.isError) error = result; }
    else { try { result = (await registry.executeAsync(command, args)).data; } catch (e) { error = { code: e.code, message: e.message }; } }
    raw.requests.push({ command, args, result: error ?? result, error: !!error });
    if (code) { assert.equal(error?.code, code); return error; }
    assert.equal(error, undefined, JSON.stringify(error)); return result;
  };
  const audioPath = join(root, 'assets/neutral-tone.wav'), scenePath = join(root, 'scenes/main.game.json'), agentsPath = join(root, 'AGENTS.md');
  const originalAudio = readFileSync(audioPath), originalScene = readFileSync(scenePath), originalAgents = readFileSync(agentsPath);
  const source = () => Object.fromEntries(Object.keys(seed.sourceHashes).map(p => [p, hashFile(join(root, p))]));
  const start = { ticks: 1, continuous: false, seed: 1701, recordInputs: true };
  try {
    raw.before = source(); const first = await call('runtime.start', start), trace = await call('runtime.read_trace', { components });
    assert.equal(first.tick, 1); assert.equal(first.status, 'paused'); assert.equal(trace.observation.components.length, 2);
    raw.first = first; raw.initialTrace = trace;
    const log = await call('runtime.export_input_log', guard(first)); raw.originalLog = log;
    const logPath = join(root, '.aigame/local/native-input-logs', log.inputLogId.slice('native-input-log:'.length) + '.json'), logHash = hashFile(logPath); raw.logPath = logPath; raw.originalLogSha256 = logHash; artifacts.push(logPath);
    writeFileSync(agentsPath, Buffer.concat([originalAgents, Buffer.from('\nLocal authoring-only rule.\n')]));
    assert.equal((await call('runtime.export_input_log', guard(first))).inputLogId, log.inputLogId); writeFileSync(agentsPath, originalAgents); raw.documentationExcluded = true;
    const changedAudio = Buffer.from(originalAudio); changedAudio[44] ^= 1; writeFileSync(audioPath, changedAudio); raw.changedAudioSha256 = hashFile(audioPath);
    await call('runtime.export_input_log', guard(first), 'NATIVE_INPUT_LOG_REVISION_CONFLICT');
    await call('runtime.run_replay', { inputLogId: log.inputLogId }, 'NATIVE_INPUT_LOG_REVISION_CONFLICT');
    const preserved = await call('runtime.read_trace', { components }); assert.deepEqual(preserved.observation, trace.observation);
    await call('runtime.restart', start, 'NATIVE_RESOURCE_HASH_MISMATCH');
    const afterPreflight = await call('runtime.read_state'); assert.deepEqual(guard(afterPreflight), guard(first)); assert.equal(afterPreflight.status, 'paused'); raw.preflightPreserved = afterPreflight;
    await call('runtime.restart', { ...start, recordInputs: false }, 'NATIVE_RESOURCE_HASH_MISMATCH');
    const failed = await call('runtime.read_trace', { components }); assert.equal(failed.status, 'failed'); assert.equal(failed.sessionId, undefined); assert.equal(failed.observation, null); raw.failedOwner = failed;
    writeFileSync(audioPath, originalAudio);
    const recovered = await call('runtime.restart', start); assert.notEqual(recovered.sessionId, first.sessionId);
    await call('runtime.advance_ticks', { ...guard(first), ticks: 1 }, 'RUNTIME_CHECKPOINT_CONFLICT');
    const recoveredTrace = await call('runtime.read_trace', { components }); assert.deepEqual(recoveredTrace.observation.components, trace.observation.components); assert.equal(recoveredTrace.tick, 1); raw.recovered = recovered;
    const scene = JSON.parse(originalScene.toString('utf8')), ui = scene.objects.flatMap(o => o.components).find(c => c.id === 'fixture:ui-state'); ui.data.text = 'Revised neutral'; writeFileSync(scenePath, JSON.stringify(scene, null, 2) + '\n');
    await call('runtime.export_input_log', guard(recovered), 'NATIVE_INPUT_LOG_REVISION_CONFLICT');
    const revised = await call('runtime.restart', start), revisedTrace = await call('runtime.read_trace', { components });
    assert.notEqual(revised.sessionId, recovered.sessionId); assert.equal(revisedTrace.observation.components.find(c => c.key.component === 'fixture:ui-state').component.value.text, 'Revised neutral'); raw.revised = revised; raw.revisedTrace = revisedTrace;
    await call('runtime.run_replay', { inputLogId: log.inputLogId }, 'NATIVE_INPUT_LOG_REVISION_CONFLICT');
    writeFileSync(scenePath, originalScene);
    const restored = await call('runtime.restart', start), finalTrace = await call('runtime.read_trace', { components });
    assert.deepEqual(finalTrace.observation.components, trace.observation.components); assert.equal((await call('runtime.export_input_log', guard(restored))).inputLogId, log.inputLogId); assert.equal(hashFile(logPath), logHash);
    assert.deepEqual(source(), raw.before); raw.finalTrace = finalTrace; raw.after = source(); raw.finalLogSha256 = hashFile(logPath);
    return { resourceRejects: 2, revisionRejects: 4, staleGuardRejects: 1, documentationExcluded: true, failedOwnerRetired: true, newSourceObserved: true, exactSourceAndRecipeRestored: true, qualification: 'NOT_RUN' };
  } catch (e) { raw.error = e.stack; throw e; }
  finally {
    writeFileSync(audioPath, originalAudio); writeFileSync(scenePath, originalScene); writeFileSync(agentsPath, originalAgents);
    try { raw.stopped = await call('runtime.stop'); } finally { registry?.dispose(); if (client) { await client.close(); artifacts.push(transcript, transcript + '-launch.json'); } raw.closed = true; put(label + '-observations.json', raw); }
  }
} })));
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P89-01-runtime-revision-integration', 'CURRENT_SOURCE_RESOURCE_AND_RECORDING_INVALIDATION_NOT_GUI_AUDIO_OR_FULL_P89', cases,
  [...new Set([process.argv[1], profilePath, profile.fixture, profile.preparedDelivery, ...Object.keys(deps.metafile.inputs), ...Object.keys(prepared.sources), ...Object.keys(prepared.hashes), ...fixture.presets.flatMap(s => Object.keys(s.sourceHashes).map(p => join(s.root, p)))])], () => artifacts);
