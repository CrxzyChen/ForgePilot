import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const contractPath = 'docs/design/R17-MCP-ERROR-RETURN-CONTRACT-v1.json';
const contract = readJson<{ cases: string[]; maxReturnedBytes: number }>(contractPath);
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson<{ presets: { preset: string; root: string; sourceHashes: Record<string, string> }[] }>(fixturePath).presets.find(p => p.preset === '2d')!;
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const base = resolve('artifacts/engine-functional/r17-mcp-error-return'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const player = resolve('artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/current-release-player.exe');
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const scenePath = 'scenes/main.game.json', testPath = 'tests/error.test.json', replayPath = 'replays/error.input.json';
const recipe = { version: 'native-project-test/1', seed: 1701, ticks: 1, inputs: [], assertions: [{ id: 'assert:root', tick: 1, target: { objectId: 'fixture:root' }, operator: 'exists' }] };
const invalidPath = join(out, 'invalid-scene.json');
writeFileSync(invalidPath, JSON.stringify({ ...readJson<Record<string, unknown>>(join(seed.root, scenePath)), ['x'.repeat(contract.maxReturnedBytes + 256)]: true }));
const projects = contract.cases.map(id => {
  const root = join(out, id.replaceAll('.', '-')); cpSync(seed.root, root, { recursive: true });
  mkdirSync(join(root, 'tests'), { recursive: true }); mkdirSync(join(root, 'replays'), { recursive: true });
  writeFileSync(join(root, testPath), JSON.stringify(recipe));
  writeFileSync(join(root, replayPath), JSON.stringify({ version: 'native-project-replay/1', seed: 1701, ticks: 1, inputs: [] }));
  return { id, root };
});
const artifacts: string[] = [], observations: unknown[] = [];
const cases = projects.map(p => ({ id: p.id, async run() {
  const scene = join(p.root, scenePath), original = readFileSync(scene), before = workspaceFingerprint(p.root);
  const client = nativeMcpClient(p.root, undefined, process.execPath, { command: process.execPath, args: [resolve('studio/server/engine-mcp-server.ts'), '--project', p.root], env: { AIGAME_STUDIO_GAME_RUNTIME: player, AIGAME_STUDIO_UI_FONT: font } });
  try {
    await client.call('project.get_info', {});
    writeFileSync(scene, readFileSync(invalidPath)); const invalidFingerprint = workspaceFingerprint(p.root);
    const args = p.id === 'test.run' ? { path: testPath } : p.id === 'replay.run' ? { replay: replayPath } : { profile: 'development' };
    const reply = await client.call<{ ok: boolean; code: string; message: string; details?: { diagnosticsStatus?: string; messageStatus?: string; maxReturnedBytes?: number } }>(p.id, args, true);
    const replyPath = join(out, p.id + '-reply.json'); writeFileSync(replyPath, JSON.stringify(reply)); artifacts.push(replyPath);
    assert.equal(workspaceFingerprint(p.root), invalidFingerprint); assert.equal(reply.ok, false);
    observations.push({ id: p.id, code: reply.code, bytes: Buffer.byteLength(JSON.stringify(reply)), messageBytes: Buffer.byteLength(reply.message), sourceWrites: 0 });
    writeFileSync(scene, original);
    const recovered = await client.call<{ passed: boolean; status: string }>('test.run', { path: testPath });
    assert.equal(recovered.passed, true); assert.equal(recovered.status, 'completed');
    const recoveryPath = join(out, p.id + '-recovery.json'); writeFileSync(recoveryPath, JSON.stringify(recovered)); artifacts.push(recoveryPath);
    assert.equal(reply.code, 'NATIVE_PROJECT_FIELD_UNKNOWN');
    assert(Buffer.byteLength(JSON.stringify(reply)) <= contract.maxReturnedBytes, `${p.id} error: ${Buffer.byteLength(JSON.stringify(reply))} bytes`);
    assert.equal(reply.details?.messageStatus, 'OMITTED_OVER_BUDGET');
    assert.equal(reply.details?.maxReturnedBytes, contract.maxReturnedBytes);
    return { code: reply.code, bytes: Buffer.byteLength(JSON.stringify(reply)), actualMcp: true, nativeRecovery: true, sourceWrites: 0 };
  } finally { writeFileSync(scene, original); assert.equal(workspaceFingerprint(p.root), before); await client.close(); }
} }));
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-error-return', process.argv.includes('--baseline') ? 'BASELINE' : 'ACTUAL_TOOL_EXCEPTION_RETURN', cases,
  [process.argv[1]!, contractPath, fixturePath, invalidPath, player, font, 'target/debug/game-runtime.exe', 'target/debug/kernelctl.exe', 'node_modules/typescript/lib/typescript.js', 'package-lock.json', ...Object.keys(createRequire(import.meta.url).cache).filter(p => p.includes('node_modules')), ...Object.keys(deps.metafile!.inputs), ...projects.flatMap(p => [...Object.keys(seed.sourceHashes), testPath, replayPath].map(f => join(p.root, f)))],
  () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify(observations, null, 2)); return [...artifacts, path]; });
