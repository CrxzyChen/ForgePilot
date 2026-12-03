import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
const modules = ['studio/workspace/native-project-replay-service.ts', 'studio/workspace/runtime-project-test-service.ts', 'studio/capabilities/installed-capability-test-runner.ts'];
if (process.argv[2] === '--cold-child') {
  const targets = new Map(modules.map(p => [resolve(p).toLowerCase(), p])), loads = Object.fromEntries(modules.map(p => [p, 0]));
  const hooks = registerHooks({ load(url, context, nextLoad) {
    const path = url.startsWith('file:') ? targets.get(fileURLToPath(url).toLowerCase()) : undefined;
    if (path) loads[path]!++;
    return nextLoad(url, context);
  } });
  const { StudioCommandRegistry } = await import('../../studio/workspace/studio-command-registry.ts');
  const registry = new StudioCommandRegistry({ projectRoot: process.argv[3]!, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: resolve('target/debug/game-runtime.exe') });
  try {
    const before = { ...loads };
    const edit = registry.execute('scene.component.update', { scene: 'scenes/main.game.json', objectId: 'fixture:root', componentId: 'fixture:transform', data: { position: { x: 3, y: 4 } } });
    assert.equal(edit.changed, true);
    const search = registry.execute('project.search', { query: 'Neutral' });
    const description = registry.execute('runtime.sdk.describe');
    const discovered = registry.execute('capability.test.list');
    assert(search && description.data && discovered.data);
    console.log(JSON.stringify({ before, after: loads, actualSourceEdit: true, discoveryCommands: ['project.search', 'runtime.sdk.describe', 'capability.test.list'] }));
    for (const p of modules) assert.equal(loads[p], 0, `Unused executor ${p} was loaded`);
  } finally { registry.dispose(); hooks.deregister(); }
} else {
  const baseline = process.argv.includes('--baseline'), fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
  const fixture = readJson<{ version: string; presets: Array<{ preset: string; root: string; sourceHashes: Record<string, string> }> }>(fixturePath); assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
  const seed = fixture.presets.find(p => p.preset === '2d')!;
  for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
  const base = resolve('artifacts/engine-functional/r17-deferred-runners-cold'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(seed.root, root, { recursive: true });
  const deps = await build({ entryPoints: [process.argv[1]!, 'studio/workspace/compute-service-host.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
  const preactor = join(out, 'preactor.json'); writeFileSync(preactor, JSON.stringify({ actorsStarted: 0, fixture: fixturePath, baseline, modules, originalSourceWritesExpected: 1, loaderObserver: 'Node native load hooks; returned loader values unchanged', qualification: 'NOT_RUN', formalAdmission: false }, null, 2));
  const artifacts: string[] = [];
  await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-deferred-runners-cold', baseline ? 'BASELINE' : 'ACTUAL_COLD_REGISTRY_SOURCE_AND_DISCOVERY_ZERO_UNUSED_RUNNER_LOADS', [{ id: 'ordinary-source-and-discovery-load-zero-unused-async-command-runners', run() {
    const child = spawnSync(process.execPath, [process.argv[1]!, '--cold-child', root], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 });
    const stdout = join(out, 'cold-stdout.txt'), stderr = join(out, 'cold-stderr.txt'); writeFileSync(stdout, child.stdout ?? ''); writeFileSync(stderr, `${child.stderr ?? ''}${child.error ?? ''}`); artifacts.push(stdout, stderr);
    assert.equal(child.status, 0, `${child.stderr}\n${child.stdout}`);
    const result = JSON.parse(child.stdout!); for (const p of modules) { assert.equal(result.before[p], 0); assert.equal(result.after[p], 0); }
    const differences = Object.entries(seed.sourceHashes).filter(([p, h]) => hashFile(join(root, p)) !== h).map(([p]) => p); assert.deepEqual(differences, ['scenes/main.game.json']);
    return { ...result, intentionalOwnedFixtureSourceWrites: 1, otherSourceFilesUnchanged: true };
  } }], [process.argv[1]!, fixturePath, preactor, 'docs/design/R17-DEFERRED-COMMAND-RUNNERS-v1.json', 'docs/design/R17-AUTHORING-CONTRACT-v1.json', 'package-lock.json', 'node_modules/typescript/package.json', 'node_modules/typescript/lib/typescript.js', process.execPath, ...Object.keys(deps.metafile!.inputs), ...Object.keys(seed.sourceHashes).map(p => join(seed.root, p)), ...['kernelctl.exe', 'game-runtime.exe', 'ai-game-player.exe'].map(n => resolve('target/debug', n))], () => artifacts);
}
