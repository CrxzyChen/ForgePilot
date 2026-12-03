import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { hashFile, readJson, runEngineGate, type EngineCase } from './evidence.ts';
import type { StudioCommandRegistry as Registry } from '../../studio/workspace/studio-command-registry.ts';

const kinds = ['replay', 'test', 'installed'] as const;
type Kind = typeof kinds[number];
const modulePath = (kind: Kind) => kind === 'installed' ? 'studio/capabilities/installed-capability-test-runner.ts' : `studio/workspace/${kind === 'replay' ? 'native-project-replay' : 'runtime-project-test'}-service.ts`;
const command = (kind: Kind) => kind === 'replay' ? 'runtime.run_replay' : kind === 'test' ? 'test.run' : 'capability.test.run';
const input = (kind: Kind) => kind === 'replay' ? { replay: 'replays/cold.input.json' } : kind === 'test' ? { test: 'tests/cold.test.json' } : { id: 'native:component-access/1' };
const reports = (root: string) => ['native-replays', 'test-results'].flatMap(p => { const dir = join(root, '.aigame/local', p); return existsSync(dir) ? readdirSync(dir).map(n => join(dir, n)) : []; });

if (process.argv[2] === '--child' || process.argv[2] === '--bundle-child') {
  const bundled = process.argv[2] === '--bundle-child', root = process.argv[3]!, kind = process.argv[4] as Kind, action = process.argv[5]!;
  let registry: Registry | undefined, loads = 0;
  const controller = new AbortController();
  const target = resolve(modulePath(kind)).toLowerCase();
  const hooks = bundled ? undefined : registerHooks({ load(url, context, nextLoad) {
    if (url.startsWith('file:') && fileURLToPath(url).toLowerCase() === target) { loads++; if (action === 'cancel') controller.abort(); if (action === 'dispose') registry!.dispose(); }
    return nextLoad(url, context);
  } });
  const { StudioCommandRegistry } = await import(bundled ? pathToFileURL(process.argv[6]!).href : '../../studio/workspace/studio-command-registry.ts');
  const open = () => new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: resolve('target/debug/game-runtime.exe'), playerExecutablePath: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') }) as Registry;
  registry = open();
  const rows: unknown[] = [];
  const positive = async (actor: Registry, selected: Kind) => {
    const result = await actor.executeAsync(command(selected), input(selected));
    const data = result.data as { status: string; tick?: number; passed?: boolean; comparison?: string; assertions?: Array<{ status: string }>; runs?: Array<{ pid: number; checkpointSha256: string; receipt: { next_tick: number } }> };
    assert.equal(data.status, 'completed');
    if (selected === 'replay') { assert.equal(data.tick, 2); assert.equal(data.comparison, 'NOT_RUN'); assert.equal(data.passed, false); }
    if (selected === 'test') { assert.equal(data.tick, 2); assert.equal(data.assertions!.length, 2); assert(data.assertions!.every(a => a.status === 'passed')); }
    if (selected === 'installed') { assert.equal(data.passed, true); assert.equal(data.runs!.length, 2); assert.equal(new Set(data.runs!.map(r => r.pid)).size, 2); assert.equal(new Set(data.runs!.map(r => r.checkpointSha256)).size, 1); assert(data.runs!.every(r => r.receipt.next_tick === 2)); }
    assert(reports(root).length > 0); rows.push({ kind: selected, data });
  };
  try {
    assert.equal(loads, 0); assert.equal(reports(root).length, 0);
    if (bundled) { for (const selected of kinds) await positive(registry, selected); }
    else {
      const preCancelled = new AbortController(); preCancelled.abort();
      await assert.rejects(registry.executeAsync(command(kind), input(kind), { signal: preCancelled.signal })); assert.equal(loads, 0); assert.equal(reports(root).length, 0);
      const pending = registry.executeAsync(command(kind), input(kind), { signal: controller.signal });
      await assert.rejects(registry.executeAsync('capability.test.run', { id: 'native:component-access/1' }), (e: { code?: string }) => e.code === 'NATIVE_TEST_BUSY');
      if (action === 'cancel' || action === 'dispose') {
        await assert.rejects(pending); assert.equal(loads, 1); assert.equal(reports(root).length, 0);
        if (action === 'dispose') { await assert.rejects(registry.executeAsync(command(kind), input(kind))); registry = open(); }
        await positive(registry, kind);
      } else {
        const first = await pending; assert.equal((first.data as { status: string }).status, 'completed'); rows.push({ first: first.data });
        await positive(registry, kind); assert.equal(loads, 1);
        const previousReports = reports(root).length;
        if (kind === 'installed') await assert.rejects(registry.executeAsync(command(kind), { id: 'native:unknown/1' }), (e: { code?: string }) => e.code === 'CAPABILITY_TEST_UNKNOWN');
        else {
          const path = join(root, kind === 'replay' ? 'replays/cold.input.json' : 'tests/cold.test.json'), bytes = readFileSync(path), invalid = JSON.parse(bytes.toString()); invalid.version = 'invalid'; writeFileSync(path, JSON.stringify(invalid));
          try { await assert.rejects(registry.executeAsync(command(kind), input(kind)), (e: { code?: string }) => e.code === (kind === 'replay' ? 'NATIVE_REPLAY_DEFINITION_INVALID' : 'NATIVE_TEST_DEFINITION_INVALID')); } finally { writeFileSync(path, bytes); }
        }
        assert.equal(reports(root).length, previousReports); await positive(registry, kind);
      }
      assert.equal(loads, 1);
    }
    console.log(JSON.stringify({ kind, action, bundled, loads: bundled ? 'INLINE_MODULE_INITIALIZERS_NOT_NODE_LOAD_HOOKS' : loads, busyRejectedDuringFirstImport: !bundled, alreadyCancelledLoads: 0, successfulReports: reports(root).length, rows, qualification: 'NOT_RUN', formalAdmission: false }));
  } finally { registry.dispose(); hooks?.deregister(); }
} else {
  const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
  const fixture = readJson<{ version: string; presets: Array<{ preset: string; root: string; sourceHashes: Record<string, string> }> }>(fixturePath); assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
  const seed = fixture.presets.find(p => p.preset === '2d')!; for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
  const base = resolve('artifacts/engine-functional/r17-deferred-runners-lifecycle'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
  const entry = join(out, 'registry-entry.ts'); writeFileSync(entry, `export { StudioCommandRegistry } from ${JSON.stringify(resolve('studio/workspace/studio-command-registry.ts').replaceAll('\\', '/'))};\n`);
  const delivered: string[] = [], dependencies = new Set<string>();
  const registryEntry = join(out, 'host/registry.mjs');
  for (const [source, outfile] of [[entry, registryEntry], ['studio/workspace/runtime-session-worker.ts', join(out, 'native-session-worker/worker.js')]]) {
    const result = await build({ entryPoints: [source!], outfile: outfile!, bundle: true, platform: 'node', format: 'esm', packages: 'external', metafile: true, logLevel: 'silent' });
    Object.keys(result.metafile!.inputs).forEach(p => dependencies.add(p)); delivered.push(outfile!);
  }
  const artifacts = [...delivered];
  const launch = (kind: Kind, action: string, bundled = false) => {
    const root = join(out, `${kind}-${action}`); cpSync(seed.root, root, { recursive: true }); mkdirSync(join(root, 'replays'), { recursive: true }); mkdirSync(join(root, 'tests'), { recursive: true });
    writeFileSync(join(root, 'replays/cold.input.json'), JSON.stringify({ version: 'native-project-replay/1', seed: 1701, ticks: 2, inputs: [] }));
    writeFileSync(join(root, 'tests/cold.test.json'), JSON.stringify({ version: 'native-project-test/1', seed: 1701, ticks: 2, assertions: [{ id: 'cold:root', tick: 0, target: { objectId: 'fixture:root' }, operator: 'exists' }, { id: 'cold:position', tick: 0, target: { objectId: 'fixture:root', componentId: 'fixture:transform', field: 'position' }, operator: 'equals', expected: { x: 0, y: 0 } }] }));
    const child = spawnSync(process.execPath, [process.argv[1]!, bundled ? '--bundle-child' : '--child', root, kind, action, registryEntry], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
    for (const [name, value] of [['stdout', child.stdout ?? ''], ['stderr', `${child.stderr ?? ''}${child.error ?? ''}`]]) { const p = join(out, `${kind}-${action}-${name}.txt`); writeFileSync(p, value!); artifacts.push(p); }
    assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`);
    const differences = Object.entries(seed.sourceHashes).filter(([p, h]) => hashFile(join(root, p)) !== h); assert.deepEqual(differences, []);
    return { ...JSON.parse(child.stdout!), originalFixtureSourceFilesUnchanged: true };
  };
  const cases: EngineCase[] = kinds.flatMap(kind => ['repeat', 'cancel', 'dispose'].map(action => ({ id: `${kind}-first-load-${action}-busy-and-recovery`, run: () => launch(kind, action) })));
  cases.push({ id: 'private-esbuild-delivery-actual-three-command-first-use', run: () => launch('replay', 'bundle', true) });
  const observed = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' }); Object.keys(observed.metafile!.inputs).forEach(p => dependencies.add(p));
  await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-deferred-runners-lifecycle', 'ACTUAL_FRESH_SOURCE_ASYNC_RUNNER_LIFECYCLE_AND_PRIVATE_ESBUILD_DELIVERY', cases, [process.argv[1]!, fixturePath, 'docs/design/R17-DEFERRED-COMMAND-RUNNERS-v1.json', 'docs/design/R17-DEFERRED-RUNNER-SOURCE-BOUNDARY-v1.json', 'package-lock.json', process.execPath, ...dependencies, ...Object.keys(seed.sourceHashes).map(p => join(seed.root, p)), ...['kernelctl.exe', 'game-runtime.exe', 'ai-game-player.exe'].map(n => resolve('target/debug', n)), 'third-party/ai-game-sans-sc/AIGameSansSC.ttf', 'docs/design/R17-DEFERRED-RUNNERS-CHECKER-CORRECTION-v1.json'], () => artifacts);
}
