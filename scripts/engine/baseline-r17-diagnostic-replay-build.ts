import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioGameBuildService } from '../../studio/workspace/studio-game-build-service.ts';
import { r17SourceFiles } from './r17-authoring-fixture-v4.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath = process.argv[2]; assert(fixturePath);
const fixture = readJson<any>(fixturePath); assert.equal(fixture.version, 'r17-neutral-authoring-source/4');
const base = resolve('artifacts/engine-functional/r17-diagnostic-replay-build-baseline'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'prepared-'));
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const rows: any[] = [];
const actors = fixture.presets.map((seed: any) => {
  for (const [path, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, path)), hash);
  const root = join(out, 'actors', seed.preset); cpSync(seed.root, root, { recursive: true });
  const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: resolve('target/debug/game-runtime.exe'), playerExecutablePath: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') });
  return { root, preset: seed.preset, registry };
});
const preactor = join(out, 'preactor.json');
writeFileSync(preactor, JSON.stringify({ fixture: fixturePath, fixtureSha256: hashFile(fixturePath), actorsStarted: 0, expectedPorts: ['diagnostics.list', 'runtime.export_input_log', 'runtime.run_replay', 'build.windows'], replayInput: { replay: 'replays/smoke.input.json' }, scope: 'Actual selected native registry/build ports. No GPU/window/offline executable launch or full task acceptance.' }, null, 2) + '\n');
const sources = [...new Set([process.argv[1]!, fixturePath, preactor, ...Object.keys(deps.metafile!.inputs), ...nativeRuntimeEvidenceSources(), 'target/debug/kernelctl.exe', 'target/debug/game-runtime.exe', 'target/debug/ai-game-player.exe', 'third-party/ai-game-sans-sc/AIGameSansSC.ttf', ...actors.flatMap((a: any) => r17SourceFiles(a.root))])];
try {
  await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-port-baseline', 'BASELINE', actors.flatMap((actor: any) => ['diagnostics', 'export-input', 'replay', 'build'].map(port => ({
    id: `P88-02-C1/${actor.preset}/${port}`,
    async run() {
      const start = performance.now();
      try {
        let value: any;
        if (port === 'diagnostics') { value = actor.registry.execute('diagnostics.list', { path: 'scripts/neutral.ts' }).data; assert(Array.isArray(value)); assert(!value.some((d: any) => d.severity === 'error'), JSON.stringify(value)); }
        else if (port === 'export-input') { value = (await actor.registry.executeAsync('runtime.export_input_log', {})).data; assert(value?.inputLogId); }
        else if (port === 'replay') { value = (await actor.registry.executeAsync('runtime.run_replay', { replay: 'replays/smoke.input.json' })).data; assert(value?.passed === true || value?.ok === true); }
        else { value = await new StudioGameBuildService({ projectRoot: actor.root, runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'), engineVersion: '0.4.0-preview.1' }).execute('build.windows', { profile: 'development' }); assert.equal(value.ok, true); }
        rows.push({ preset: actor.preset, port, status: 'PASS', ms: performance.now() - start, value });
        return { port, selectedBackend: 'game-runtime', value, scope: 'Port baseline only, not independent launch qualification' };
      } catch (error: any) { rows.push({ preset: actor.preset, port, status: 'FAIL', ms: performance.now() - start, error: { code: error.code ?? error.name, message: error.message, details: error.details } }); throw error; }
    },
  }))), sources, () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify(rows, null, 2) + '\n'); return [preactor, path]; });
} finally { for (const actor of actors) actor.registry.dispose(); }
