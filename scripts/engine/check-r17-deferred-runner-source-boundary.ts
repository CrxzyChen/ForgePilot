import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { hashFile, readJson, runEngineGate, type EngineCase } from './evidence.ts';

if (process.argv[2] === '--child') {
  const mode = process.argv[3]!, root = process.argv[4]!;
  const target = resolve(`studio/workspace/${mode === 'replay' ? 'native-project-replay' : 'runtime-project-test'}-service.ts`).toLowerCase();
  const changedPath = join(root, mode === 'replay' ? 'scripts/neutral.ts' : 'tests/cold.test.json');
  const changed = Buffer.concat([readFileSync(changedPath), Buffer.from(mode === 'replay' ? '\n// External first-import edit.\n' : '\n ')]);
  let loads = 0;
  const hooks = registerHooks({ load(url, context, nextLoad) {
    if (url.startsWith('file:') && fileURLToPath(url).toLowerCase() === target) { loads++; writeFileSync(changedPath, changed); }
    return nextLoad(url, context);
  } });
  const { StudioCommandRegistry } = await import('../../studio/workspace/studio-command-registry.ts');
  const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: resolve('target/debug/game-runtime.exe') });
  let outcome: { code?: string; status?: string } = {};
  try {
    try { const r = await registry.executeAsync(mode === 'replay' ? 'runtime.run_replay' : 'test.run', mode === 'replay' ? { replay: 'replays/cold.input.json' } : { test: 'tests/cold.test.json' }); outcome = { status: (r.data as { status: string }).status }; }
    catch (e) { outcome = { code: (e as { code?: string }).code }; }
    const observation = { mode, loads, outcome, externalBytesPreserved: readFileSync(changedPath).equals(changed), successfulReplayReportDirectoryExists: existsSync(join(root, '.aigame/local/native-replays')), qualification: 'NOT_RUN' };
    console.log(JSON.stringify(observation));
    assert.equal(loads, 1); assert.equal(outcome.code, mode === 'replay' ? 'NATIVE_REPLAY_SOURCE_CHANGED' : 'NATIVE_TEST_SOURCE_CHANGED'); assert(observation.externalBytesPreserved); assert.equal(observation.successfulReplayReportDirectoryExists, false);
  } finally { registry.dispose(); hooks.deregister(); }
} else {
  const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
  const fixture = readJson<{ version: string; presets: Array<{ preset: string; root: string; sourceHashes: Record<string, string> }> }>(fixturePath); assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
  const seed = fixture.presets.find(p => p.preset === '2d')!; for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
  const base = resolve('artifacts/engine-functional/r17-deferred-runner-source-boundary'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
  const deps = await build({ entryPoints: [process.argv[1]!, 'studio/workspace/studio-command-registry.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
  const artifacts: string[] = [];
  const cases: EngineCase[] = ['replay', 'test'].map(mode => ({ id: `fresh-${mode}-import-preserves-original-source-conflict`, run() {
    const root = join(out, mode); cpSync(seed.root, root, { recursive: true }); mkdirSync(join(root, 'replays'), { recursive: true }); mkdirSync(join(root, 'tests'), { recursive: true });
    writeFileSync(join(root, 'replays/cold.input.json'), JSON.stringify({ version: 'native-project-replay/1', seed: 1701, ticks: 2, inputs: [] }));
    writeFileSync(join(root, 'tests/cold.test.json'), JSON.stringify({ version: 'native-project-test/1', seed: 1701, ticks: 2, assertions: [{ id: 'cold:root', tick: 0, target: { objectId: 'fixture:root' }, operator: 'exists' }] }));
    const child = spawnSync(process.execPath, [process.argv[1]!, '--child', mode, root], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 });
    for (const [name, value] of [['stdout', child.stdout ?? ''], ['stderr', `${child.stderr ?? ''}${child.error ?? ''}`]]) { const p = join(out, `${mode}-${name}.txt`); writeFileSync(p, value); artifacts.push(p); }
    assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`); return JSON.parse(child.stdout!);
  } }));
  await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-deferred-runner-source-boundary', process.argv.includes('--baseline') ? 'BASELINE' : 'ACTUAL_FIRST_IMPORT_ORIGINAL_SOURCE_CONFLICT_SCOPE', cases, [process.argv[1]!, fixturePath, 'docs/design/R17-DEFERRED-RUNNER-SOURCE-BOUNDARY-v1.json', 'package-lock.json', process.execPath, ...Object.keys(deps.metafile!.inputs), ...Object.keys(seed.sourceHashes).map(p => join(seed.root, p)), ...['kernelctl.exe', 'game-runtime.exe'].map(n => resolve('target/debug', n))], () => artifacts);
}
