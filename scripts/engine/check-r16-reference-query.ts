import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioLanguageService } from '../../studio/workspace/studio-language-service.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const contract = 'docs/testing/R16-REFERENCE-QUERY.json';
const delivery = 'artifacts/engine-functional/R16/public-audio2-delivery/run-FwoJ2K/result.json';
const receipt = JSON.parse(readFileSync(delivery, 'utf8'));
for (const [p, h] of Object.entries({ ...receipt.hashes, ...receipt.artifactHashes })) assert.equal(hashFile(p), h, p);
const source = dirname(receipt.cases.find((c: { id: string }) => c.id === 'ordinary-project10-mixed-sdk-player15').details.package);
const base = resolve('artifacts/engine-functional/r16-reference-query');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project');
cpSync(source, root, { recursive: true });
const file = join(root, 'scenes/reference-neutral.json');
writeFileSync(file, JSON.stringify({ id: 'scene:reference-neutral', name: 'Reference A', objects: [] }));
const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe') }, 'memory');
const query = (args: Record<string, unknown> = {}) => {
  if (baseline) return registry.execute('project.references', args).data;
  const method = Reflect.get(registry, 'projectReferences');
  assert.equal(typeof method, 'function');
  return Reflect.apply(method, registry, [args]);
};
const observations: Record<string, unknown> = {};
try {
  await runEngineGate('R16', 'r16-reference-query/1', 'reference-query' + (baseline ? '-baseline' : ''), baseline ? 'BASELINE' : 'REFERENCE_QUERY_WORK_REDUCTION_NOT_RSS', [
    { id: 'thirty-reference-queries-no-workspace-snapshots', run() {
      // Preserve and restore the original method; the observer explicitly binds its receiver.
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const snapshot = registry.snapshot;
      let snapshots = 0;
      registry.snapshot = function () { snapshots++; return snapshot.call(this); };
      try {
        const expected = new StudioLanguageService(root).references();
        for (let i = 0; i < 30; i++) assert.deepEqual(query(), expected);
        observations.work = { queries: 30, snapshots };
        assert.equal(snapshots, 0);
        return observations.work;
      } finally { registry.snapshot = snapshot; }
    } },
    { id: 'command-filter-and-explicit-snapshot-parity', run() {
      for (const filter of [{}, { id: 'scene:reference-neutral' }, { path: 'scenes/reference-neutral.json' }, { id: 'missing' }]) {
        const full = registry.execute('project.references', filter);
        assert.equal(full.command, 'project.references'); assert.equal(full.changed, false);
        assert.equal(full.message, '已读取 Scene、Component、脚本、System 与 Event 双向引用。');
        assert.equal(full.refresh, 'none');
        assert(!('snapshot' in full));
        assert(registry.snapshot().files.some(f => f.path === 'scenes/reference-neutral.json'));
        assert.deepEqual(full.data, new StudioLanguageService(root).references(filter));
        assert.deepEqual(query(filter), full.data);
      }
      return { filters: 4, explicitSnapshotPreserved: true };
    } },
    { id: 'same-size-mtime-and-result-isolation', run() {
      const old = statSync(file), text = readFileSync(file, 'utf8');
      const first = query();
      writeFileSync(file, text.replace('Reference A', 'Reference B')); utimesSync(file, old.atime, old.mtime);
      assert.equal(statSync(file).size, old.size);
      const expected = new StudioLanguageService(root).references();
      assert.notDeepEqual(first, expected);
      assert.deepEqual(query(), expected);
      const result = query() as ReturnType<StudioLanguageService['references']>;
      result.symbols.splice(0); result.references.splice(0);
      assert.deepEqual(query(), expected);
      return { sameSizeMtime: true, detachedResults: true };
    } },
    { id: 'invalid-filter-errors-preserved', run() {
      for (const input of [{ id: 1 }, { path: false }, { id: '' }]) {
        let expected: unknown;
        try { registry.execute('project.references', input); } catch (e) { expected = e; }
        assert(expected instanceof Error);
        assert.throws(() => query(input), (error: unknown) => error instanceof Error && error.message === expected.message);
      }
      return { invalidInputs: 3 };
    } },
  ], [process.argv[1]!, contract, delivery, 'scripts/engine/evidence.ts', 'package-lock.json',
    'studio/workspace/studio-command-registry.ts', 'studio/workspace/studio-language-service.ts',
    'studio/electron/contracts.ts', 'studio/electron/preload.ts', 'studio/electron/main.ts', 'studio/electron/renderer/Workbench.tsx'], () => {
    const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify(observations, null, 2)); return [path];
  });
} finally { registry.dispose(); }
