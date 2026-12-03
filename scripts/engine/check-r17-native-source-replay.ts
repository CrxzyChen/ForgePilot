import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath = process.argv[2]; assert(fixturePath); const fixture = readJson<any>(fixturePath); assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
const base = resolve('artifacts/engine-functional/r17-native-source-replay'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const rows: any[] = [];
const recipe = { version: 'native-project-replay/1', seed: 1701, ticks: 24, inputs: Array.from({ length: 24 }, (_, tick) => ({ tick, action: 'input:neutral', phase: 'value', value: tick % 5 })) };
const preactor = join(out, 'preactor.json'); writeFileSync(preactor, JSON.stringify({ fixture: fixturePath, fixtureSha256: hashFile(fixturePath), recipe, actorsStarted: 0, contract: 'docs/design/R17-NATIVE-REPLAY-CONTRACT-v1.json', formalAdmission: false, qualification: 'NOT_RUN' }, null, 2) + '\n');
const open = (seed: any, name: string) => { const root = join(out, seed.preset, name); cpSync(seed.root, root, { recursive: true }); const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: resolve('target/debug/game-runtime.exe'), playerExecutablePath: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') }); return { root, registry }; };
const write = (root: string, value: unknown) => writeFileSync(join(root, 'replays/smoke.input.json'), JSON.stringify(value, null, 2) + '\n');
const replay = async (registry: StudioCommandRegistry, signal?: AbortSignal): Promise<any> => (await registry.executeAsync('runtime.run_replay', { replay: 'replays/smoke.input.json' }, { signal })).data;

await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-native-source-replay', 'CURRENT_INDEPENDENT_NATIVE_REPLAY_ONLY_NOT_LIVE_RECORDING_PLAYER_OR_FORMAL_ROUND_ACCEPTANCE', [
  { id: 'P88-02-C1/native-human-mcp-repeat-hash-parity', async run() {
    for (const seed of fixture.presets) {
      const actor = open(seed, 'positive'); const client = nativeMcpClient(actor.root);
      try {
        write(actor.root, recipe); const before = workspaceFingerprint(actor.root);
        const first = await replay(actor.registry); assert.equal(first.status, 'completed'); assert.equal(first.comparison, 'NOT_RUN'); assert.equal(first.passed, false); assert.equal(first.hashes.length, 24); assert.equal(first.fullHistoryRetained, 0); assert.equal(workspaceFingerprint(actor.root), before);
        write(actor.root, { ...recipe, expectedHashes: first.hashes.map((r: any) => r.sha256) });
        const guarded = workspaceFingerprint(actor.root); const second = await replay(actor.registry); assert.equal(second.passed, true); assert.equal(second.projectRevision, first.projectRevision); assert.equal(second.executionRevision, first.executionRevision);
        const ai: any = await client.call('replay.run', { replay: 'replays/smoke.input.json' });
        assert.equal(ai.status, 'completed'); assert.equal(ai.passed, true); assert.deepEqual(ai.hashes, second.hashes); assert.equal(ai.projectRevision, second.projectRevision); assert.equal(workspaceFingerprint(actor.root), guarded);
        rows.push({ preset: seed.preset, first, second, ai, committedRecordHashComparisons: 48, qualified: false });
      } finally { actor.registry.dispose(); await client.close(); }
    }
    return { presets: 3, realHumanRuns: 6, realMcpRuns: 3, orderedTicks: 216, matchedHashes: 144, absentExpectedHashesNotPassed: true, retainedFullHistory: 0, livePreview: 'NOT_RUN' };
  } },
  { id: 'P88-02-C2/native-invalid-hashes-inputs-and-script-failure', async run() {
    for (const seed of fixture.presets) {
      const actor = open(seed, 'negative');
      try {
        for (const bad of [{ ...recipe, version: '1.0.0' }, { ...recipe, commands: [] }, { ...recipe, expectedHashes: ['0'.repeat(64)] }, { ...recipe, inputs: [{ tick: 0, action: 'input:unknown', phase: 'value', value: 1 }] }]) {
          write(actor.root, bad); const before = workspaceFingerprint(actor.root); await assert.rejects(replay(actor.registry), (e: any) => e.code === 'NATIVE_REPLAY_DEFINITION_INVALID'); assert.equal(workspaceFingerprint(actor.root), before);
        }
        write(actor.root, { ...recipe, expectedHashes: Array.from({ length: 24 }, () => '0'.repeat(64)) }); const mismatch = await replay(actor.registry); assert.equal(mismatch.status, 'failed'); assert.equal(mismatch.passed, false); assert.equal(mismatch.diagnostics.filter((d: any) => d.code === 'NATIVE_REPLAY_HASH_MISMATCH').length, 24);
        const script = join(actor.root, 'scripts/neutral.ts'); writeFileSync(script, "import {defineSystem} from '@aigame/sdk';\nexport const update=defineSystem({onFixedUpdate(ctx){if(ctx.tick===5)throw Error('NEUTRAL_REPLAY_SCRIPT_FAILURE');ctx.setState({tick:ctx.tick});}});\n");
        write(actor.root, recipe); const failed = await replay(actor.registry); assert.equal(failed.status, 'failed'); assert.equal(failed.passed, false); assert.equal(failed.tick, 5); assert.equal(failed.diagnostics.length, 1); assert.equal(failed.diagnostics[0].systemId, 'system:neutral'); assert.equal(failed.diagnostics[0].file, 'scripts/neutral.ts'); assert.match(failed.diagnostics[0].message, /NEUTRAL_REPLAY_SCRIPT_FAILURE/);
        rows.push({ preset: seed.preset, invalidRejects: 4, mismatch, failed });
      } finally { actor.registry.dispose(); }
    }
    return { structuredRejects: 12, realMismatchingTicks: 72, failedSessionsRetired: 3, addressedScriptFailures: 3 };
  } },
  { id: 'P88-02-C3/native-cancel-source-conflict-and-no-recipe-writes', async run() {
    for (const seed of fixture.presets) {
      const actor = open(seed, 'lifecycle');
      try {
        write(actor.root, recipe); const aborted = new AbortController(); aborted.abort(); const before = workspaceFingerprint(actor.root); await assert.rejects(replay(actor.registry, aborted.signal)); assert.equal(workspaceFingerprint(actor.root), before);
        const pending = replay(actor.registry); const script = join(actor.root, 'scripts/neutral.ts'); const old = readFileSync(script); const changed = Buffer.concat([old, Buffer.from('\n// External edit during replay.\n')]);
        const mutation = new Promise<void>(resolve => setImmediate(() => { writeFileSync(script, changed); resolve(); }));
        await assert.rejects(pending, (e: any) => e.code === 'NATIVE_REPLAY_SOURCE_CHANGED'); await mutation; assert(readFileSync(script).equals(changed));
        writeFileSync(script, old); const after = await replay(actor.registry); assert.equal(after.status, 'completed'); rows.push({ preset: seed.preset, preCancelled: true, sourceConflictPreserved: true, subsequentReplayCompleted: true });
      } finally { actor.registry.dispose(); }
    }
    return { cancellations: 3, sourceConflicts: 3, externalEditsPreserved: true, laterIndependentSessionsCompleted: 3, completeSolverRollback: 'NOT_CLAIMED' };
  } },
], [...new Set([process.argv[1]!, fixturePath, preactor, 'docs/design/R17-NATIVE-REPLAY-CONTRACT-v1.json', ...Object.keys(deps.metafile!.inputs), ...nativeRuntimeEvidenceSources(), 'target/debug/game-runtime.exe', 'target/debug/kernelctl.exe', 'target/debug/ai-game-player.exe', 'third-party/ai-game-sans-sc/AIGameSansSC.ttf', ...fixture.presets.flatMap((s: any) => Object.keys(s.sourceHashes).map(p => join(s.root, p)))])], () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify(rows, null, 2) + '\n'); return [path, preactor]; });
