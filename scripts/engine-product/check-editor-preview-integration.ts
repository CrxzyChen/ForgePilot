import assert from 'node:assert/strict';
import fs, { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { nativeCompilerWork } from '../../studio/compiler/native-module-compiler.ts';
import { nativeDefinitionWork } from '../../studio/compiler/native-project-loader.ts';
import { applyRuntimePublication, type RuntimePublication } from '../../studio/workspace/native-runtime-publication.ts';
import type { RuntimeSessionSummary } from '../../studio/workspace/workspace-types.ts';
import { runEngineGate } from '../engine/evidence.ts';

mkdirSync('artifacts/engine-product/N07', {recursive: true});
const out = mkdtempSync(resolve('artifacts/engine-product/N07/editor-preview-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'compute-service');
const manager = new ProjectManager({templateRoot: resolve('templates'), storageDirectory: join(out, 'manager'), engineVersion: '0.4.0-preview.1'});
const project = manager.createProject({parentDirectory: out, directoryName: 'project', name: 'Editor Preview', preset: 'empty-2d', initializeGit: false});
const root = project.root, script = 'scripts/fixture.ts', executable = resolve('target/debug/game-runtime.exe');
const put = (path: string, value: unknown) => writeFileSync(join(root, path), typeof value === 'string' ? value : JSON.stringify(value, null, 2));
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const manifest = read(join(root, 'scripts/runtime.json'));
manifest.modules = [{id: 'fixture:module', source: script}];
manifest.systems = [{id: 'fixture:system', module: 'fixture:module', export: 'update', writable: [{object: 'fixture:actor', component: 'instance:n'}], object_namespace: null}];
put('scripts/runtime.json', manifest);
const components = read(join(root, 'capabilities/components.json'));
components.components.push({type: 'fixture:counter', label: 'Counter', fields: [{name: 'n', type: 'number', default: 0}]});
put('capabilities/components.json', components);
const scene = read(join(root, manifest.scene));
scene.objects.push({id: 'fixture:actor', name: 'Actor', parentId: null, enabled: true, order: 0, components: [{id: 'instance:n', type: 'fixture:counter', enabled: true, data: {n: 0}}]});
put(manifest.scene, scene);
const source = (n: number) => `import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){ctx.writeField('fixture:actor','instance:n','/n',${n});}});`;
put(script, source(13));
const initial = readFileSync(join(root, script));
const registry = new StudioCommandRegistry({projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: executable, playerExecutablePath: resolve('target/debug/ai-game-player.exe')});
const changes = new StudioChangeSetService({projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), registry});
const graph = await build({entryPoints: [import.meta.filename, 'studio/workspace/runtime-session-worker.ts', 'studio/workspace/compute-service-host.ts', 'studio/workspace/changesets/preview-worker.ts'], outdir: join(out, 'graph'), bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true});
const fixtureFiles = readdirSync(root, {recursive: true, withFileTypes: true}).filter(e => e.isFile()).map(e => join(e.parentPath, e.name)).filter(p => !p.replaceAll('\\', '/').includes('/.aigame/'));
const raw: string[] = [];
const record = (label: string, value: unknown) => {const p = join(out, label + '.json'); writeFileSync(p, JSON.stringify(value, null, 2)); raw.push(p);};
function edit(content: string) {return registry.execute('project.file.write', {path: script, content, baseHash: registry.readText(script).hash});}
async function trace() {return await registry.executeNativeLive('runtime.read_trace', {components: [{object: 'fixture:actor', component: 'instance:n'}]}) as {observation: {components: Array<{component: {value: {n: number}}}>} & Record<string, unknown>};}
const publications: RuntimePublication[] = [];
const stopPublication = registry.onRuntimePublication(p => publications.push(structuredClone(p)));
try {
await runEngineGate('N07', 'engine-editor-preview-integration/1', 'editor-preview-integration', 'ACTUAL_REGISTRY_TRANSACTIONS_AND_NATIVE_PREVIEW', [
  {id: 'manual-and-reviewed-ai-writes-share-command-bytes-history-and-approval', async run() {
    const input = {path: script, content: source(23), baseHash: registry.readText(script).hash};
    const manual = registry.execute('project.file.write', input); assert.equal(manual.changed, true);
    const manualBytes = readFileSync(join(root, script));
    registry.execute('history.undo'); assert.deepEqual(readFileSync(join(root, script)), initial);
    const proposed = await changes.propose({summary: 'Fixture source update', operations: [{command: 'project.file.write', input}]});
    assert.equal(proposed.status, 'awaitingApproval'); assert.deepEqual(readFileSync(join(root, script)), initial);
    assert.throws(() => changes.apply(proposed.id), {code: 'CHANGESET_APPROVAL_REQUIRED'});
    changes.approve(proposed.id); const applied = changes.apply(proposed.id); assert.equal(applied.status, 'applied');
    assert.deepEqual(readFileSync(join(root, script)), manualBytes);
    const recovered = new StudioChangeSetService({projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), registry});
    assert.equal(recovered.read(proposed.id).status, 'applied');
    const rollback = recovered.rollback(proposed.id); assert.equal(rollback.status, 'rolledBack');
    assert.deepEqual(readFileSync(join(root, script)), initial);
    record('manual-ai', {manual, proposed, applied, rollback});
    return {command: 'project.file.write', identicalBytes: true, recoveredStatus: 'applied', rolledBack: true, approvalRequired: true};
  }},
  {id: 'base-path-command-and-multi-operation-failures-preserve-live-source', async run() {
    const before = registry.readText(script), bad = {path: script, content: source(23), baseHash: '0'.repeat(64)};
    assert.throws(() => registry.execute('project.file.write', bad), {code: 'WORKSPACE_BASE_CHANGED'});
    await assert.rejects(changes.propose({summary: 'Stale fixture', operations: [{command: 'project.file.write', input: bad}]}), {code: 'WORKSPACE_BASE_CHANGED'});
    assert.throws(() => registry.execute('project.file.create', {path: '../outside.ts', content: 'escape'}), {code: 'WORKSPACE_PATH_INVALID'});
    await assert.rejects(changes.propose({summary: 'Escape fixture', operations: [{command: 'project.file.create', input: {path: '../outside.ts', content: 'escape'}}]}), {code: 'WORKSPACE_PATH_INVALID'});
    await assert.rejects(changes.propose({summary: 'Read command is not a write proposal', operations: [{command: 'runtime.read_state', input: {}}]}), {code: 'CHANGESET_COMMAND_NOT_MUTATING'});
    await assert.rejects(changes.propose({summary: 'Atomic invalid fixture', operations: [
      {command: 'project.file.write', input: {path: script, content: source(23), baseHash: before.hash}},
      {command: 'project.file.create', input: {path: '../outside.ts', content: 'escape'}},
    ]}), {code: 'WORKSPACE_PATH_INVALID'});
    assert.equal(registry.readText(script).hash, before.hash);
    const proposal = await changes.propose({summary: 'Stale after approval', operations: [{command: 'project.file.write', input: {path: script, content: source(23), baseHash: before.hash}}]});
    changes.approve(proposal.id); edit(source(31));
    try {assert.throws(() => changes.apply(proposal.id), {code: 'CHANGESET_BASE_CHANGED'}); assert.equal(registry.readText(script).source, source(31));}
    finally {edit(initial.toString());}
    record('negative-proposal', proposal);
    return {negatives: 7, liveSourcePreserved: true, multiOperationPreviewAtomic: true};
  }},
  {id: 'edited-source-restart-runs-new-revision-and-rejects-old-publication', async run() {
    await registry.executeAsync('runtime.start', {ticks: 1, continuous: false});
    const old = registry.snapshot().runtime, oldTrace = await trace(); record('old-trace', oldTrace);
    assert.equal(oldTrace.observation.components[0]!.component.value.n, 13);
    registry.refreshRuntimePublication(); const oldPublication = publications.at(-1)!;
    edit(source(23));
    assert.equal(registry.snapshot().runtime.executionRevision, old.executionRevision);
    await registry.executeAsync('runtime.restart', {ticks: 1, continuous: false});
    const current = registry.snapshot().runtime, currentTrace = await trace(); record('new-trace', currentTrace);
    assert.equal(currentTrace.observation.components[0]!.component.value.n, 23);
    assert.notEqual(current.executionRevision, old.executionRevision); assert.notEqual(current.sessionId, old.sessionId);
    assert(current.generation !== undefined && old.generation !== undefined && current.generation > old.generation);
    registry.refreshRuntimePublication(); const newPublication = publications.at(-1)!;
    const applied = applyRuntimePublication(undefined, newPublication);
    assert.throws(() => applyRuntimePublication(applied, oldPublication));
    await assert.rejects(registry.executeNativeLive('runtime.advance_ticks', {sessionId: old.sessionId, generation: old.generation, expectedTick: old.tick, ticks: 1}), {code: 'RUNTIME_CHECKPOINT_CONFLICT'});
    record('revisions', {old, current, oldPublication, newPublication});
    edit('export const broken = ;');
    await assert.rejects(registry.executeAsync('runtime.restart', {ticks: 1, continuous: false}));
    const failed = registry.snapshot().runtime; record('compile-diagnostic', failed); assert.equal(failed.status, 'failed');
    assert(JSON.stringify(failed).includes('fixture.ts'));
    edit(initial.toString()); await registry.executeAsync('runtime.restart', {ticks: 1, continuous: false});
    assert.equal((await trace()).observation.components[0]!.component.value.n, 13);
    return {oldRevision: old.executionRevision, newRevision: current.executionRevision, values: [13, 23, 13], oldOutputRejected: true, compileFailureRecovered: true};
  }},
  {id: 'ordinary-input-and-sixty-ticks-do-not-reenter-authoring-work', async run() {
    await registry.executeAsync('runtime.restart', {ticks: 1, continuous: false});
    const compiler = nativeCompilerWork(), definition = nativeDefinitionWork();
    const reads: string[] = [], scans: string[] = [];
    const originalRead = fs.readFileSync, originalScan = fs.readdirSync, snapshot = registry.snapshot.bind(registry);
    fs.readFileSync = ((...args: Parameters<typeof fs.readFileSync>) => {const p = String(args[0]); if(p.toLowerCase().startsWith(root.toLowerCase())) reads.push(p); return Reflect.apply(originalRead, fs, args);}) as typeof fs.readFileSync;
    fs.readdirSync = ((...args: Parameters<typeof fs.readdirSync>) => {const p = String(args[0]); if(p.toLowerCase().startsWith(root.toLowerCase())) scans.push(p); return Reflect.apply(originalScan, fs, args);}) as typeof fs.readdirSync;
    registry.snapshot = () => {throw new Error('WORKSPACE_SNAPSHOT_IN_LIVE_TICK');}; syncBuiltinESMExports();
    let current!: RuntimeSessionSummary;
    try {
      current = await registry.executeNativeLive('runtime.read_state') as RuntimeSessionSummary;
      for(let i = 0; i < 60; i++) {
        registry.queueRuntimeInput({action: 'input:move-left', value: i % 2, source: 'automation'});
        current = await registry.executeNativeLive('runtime.advance_ticks', {sessionId: current.sessionId, generation: current.generation, expectedTick: current.tick, ticks: 1}) as RuntimeSessionSummary;
      }
    } finally {fs.readFileSync = originalRead; fs.readdirSync = originalScan; registry.snapshot = snapshot; syncBuiltinESMExports();}
    assert.equal(current.tick, 61); assert.deepEqual(reads, []); assert.deepEqual(scans, []);
    assert.deepEqual(nativeCompilerWork(), compiler); assert.deepEqual(nativeDefinitionWork(), definition);
    record('live-work', {current, reads, scans, compiler, definition});
    return {ticks: 60, sourceReads: reads.length, directoryScans: scans.length, workspaceSnapshots: 0, compilerUnchanged: true,
      scope: 'Ordinary parent live-control path plus native execution; does not claim system-wide I/O tracing or latency qualification.'};
  }},
], [import.meta.filename, 'docs/development/contracts/N07-EDITOR-PREVIEW-INTEGRATION.md', ...Object.keys(graph.metafile!.inputs), ...fixtureFiles,
  executable, resolve('target/debug/kernelctl.exe'), resolve('target/debug/ai-game-player.exe')], () => raw);
} finally {
  writeFileSync(join(root, script), initial);
  await registry.executeNativeLive('runtime.stop').catch(() => {}); stopPublication(); registry.dispose();
  await NativeSessionHost.shutdownIdleWorkers(); manager.closeProject();
}
