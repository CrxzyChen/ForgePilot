import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { verifyR13R14IgnoreLedger } from './r13-r14-ignore-ledger.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const rust = verifiedRustRegression();
const ignored = verifyR13R14IgnoreLedger(rust.ignored);
const sourceGate = 'artifacts/engine-functional/R16/project10-ui-delivery/run-Y4ZhJt/result.json';
const original = JSON.parse(readFileSync(sourceGate, 'utf8'));
const fixtureRoot = resolve('artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio');
// Reuse the exact exported fixture, not the historical compiler/binary verdict.
for (const [path, sha] of Object.entries(original.artifactHashes)) {
  if (resolve(path).startsWith(fixtureRoot + '\\')) assert.equal(hashFile(path), sha, path);
}
mkdirSync('artifacts/engine-functional/r16-player-ui-retirement', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-functional/r16-player-ui-retirement/run-'));
const root = join(out, 'project');
cpSync(fixtureRoot, root, { recursive: true });
const binary = resolve('target/debug/ai-game-player.exe');
const files: string[] = [];
const fixtureFiles = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name));

await runEngineGate('R16', 'r16-game-ui-audio/1', 'player-ui-retirement',
  'ORDINARY_PLAYER_WINDOW_UI2_RETIREMENT_NOT_DPI_OR_PERFORMANCE_QUALIFICATION', [
    {
      id: 'actual-PlayerApp-close-releases-glyph-leases-and-keeps-failed-retirement-terminal',
      run() {
        const names = [
          'ordinary_player_app_close_retires_ui2_owner_and_glyph_leases',
          'ordinary_player_app_close_keeps_live_frame_lease_failure_terminal',
        ];
        const cases = rust.runs.flatMap((run: { cases: { name: string; status: string }[] }) => run.cases);
        for (const name of names) assert(cases.some((item: { name: string; status: string }) => item.name.endsWith('::' + name) && item.status === 'ok'));
        return { report: rust.report, names, ignoredUnaccepted: ignored.all.length, window: false };
      },
    },
    {
      id: 'ordinary-exported-Player15-real-window-paints-and-retires-UI2-CPU-and-GPU-cache-ownership',
      run() {
        const capture = join(out, 'ui2.png');
        const args = ['--package', join(root, 'ui2.player.json'), '--smoke', '6', '--smoke-tick', '3', '--smoke-capture', capture];
        const child = spawnSync(binary, args, { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, AI_GAME_PLAYER_OBSERVE_UI_WORK: '1' } });
        const processPath = join(out, 'process.json');
        writeFileSync(processPath, JSON.stringify({ command: [binary, ...args], pid: child.pid, exit: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr }, null, 2));
        files.push(processPath);
        assert(!child.error, child.error?.message);assert.equal(child.status, 0, child.stdout + child.stderr);
        const result = JSON.parse(child.stdout);
        const receipt = join(out, 'window.json');writeFileSync(receipt, JSON.stringify(result, null, 2));files.push(receipt, capture);
        assert.equal(result.ok, true);assert.equal(result.renderer, 'wgpu-surface');assert.equal(result.framesPresented, 6);assert.equal(result.ticksExecuted, 3);assert.equal(result.capturedGpuFrame, true);
        const retired = result.nativeUiRetirement;
        assert.equal(retired.status, 'completed');assert.equal(retired.before.closed, false);assert.equal(retired.after.closed, true);
        assert(retired.before.paintNodes > 0);assert(retired.before.glyphResidency.entries > 0);assert(retired.gpuCacheEntriesRetired > 0);
        assert.equal(result.drawableCount, 0);assert.equal(result.staticMeshResources.residentStandaloneTextures, 0);
        assert.deepEqual(result.nativeUi, retired.before);assert.deepEqual(retired.after.retained, []);assert.equal(retired.after.focus, null);
        assert.equal(retired.after.paintNodes, 0);assert.equal(retired.after.paintItems, 0);
        for (const field of ['entries', 'payloadBytes', 'leasedEntries']) assert.equal(retired.after.glyphResidency[field], 0, field);
        const png = readFileSync(capture);assert(png.length > 10000);
        return { receipt, capture, physicalPng: [png.readUInt32BE(16), png.readUInt32BE(20)], retirement: retired, scope: 'Actual ordinary exported UI-only Player window;6 GPU-presented frames/3 SDK ticks and terminal UI ownership. GPU cache removal excludes in-flight driver memory. No30cycle/DPI/audio/performance qualification.' };
      },
    },
  ], ['scripts/engine/check-r16-player-ui-retirement.ts', 'scripts/engine/evidence.ts', 'third-party/ai-game-sans-sc/AIGameSansSC.ttf', 'package-lock.json', sourceGate, rust.report, ...Object.keys(rust.hashes), ...Object.keys(rust.binaries), ...fixtureFiles], () => files);
