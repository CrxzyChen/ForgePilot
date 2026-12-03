import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const rust = verifiedRustRegression();
mkdirSync('artifacts/engine-product/N05', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N05/rendering-'));
const probes = [
  ['camera-delivery', 'camera-delivery', []],
  ['material-delivery', 'material-delivery', []],
  ['material-features', 'material-features', []],
  ['studio-material-viewport', 'studio-material-viewport', []],
  ['sprite-source-gpu', 'sprite-source-gpu', []],
  ['studio-sprite-viewport', 'studio-sprite-viewport', []],
  ['point-light-source-gpu', 'point-light-source-gpu', []],
  ['camera-source-gpu', 'point-light-source-gpu', ['--camera']],
  ['mixed-render-delivery', 'mixed-render-delivery', []],
  ['visibility-delivery', 'visibility-delivery', []],
  ['selected-full-camera', 'selected-full-camera', []],
] as const;
const scriptFor = (name: string) => 'scripts/engine/check-r15-' + name + '.ts';
const graphs = [];
for (const source of [import.meta.filename, ...probes.map(([, name]) => scriptFor(name))]) {
  graphs.push(await build({ entryPoints: [source], write: false, outfile: join(out, 'preparation.js'), bundle: true, platform: 'node', format: 'esm', packages: 'external', metafile: true, logLevel: 'silent' }));
}
const inputs = [...new Set([import.meta.filename, 'docs/development/contracts/N05-RENDERING-CAMERA-MATERIAL.md', 'sdk/game-sdk/game-sdk.d.ts', rust.report, ...Object.keys(rust.binaries), ...graphs.flatMap(g => Object.keys(g.metafile!.inputs))])];
const hashes = Object.fromEntries(inputs.map(p => [p, hashFile(p)]));
// Immutable input snapshots keep any actual failure reviewable after a fix.
mkdirSync(join(out, 'inputs'));
const sourceSnapshots = Object.fromEntries(inputs.map((p, i) => { const target = join(out, 'inputs', String(i)); copyFileSync(p, target); return [p, target]; }));
const prior = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : undefined;
const artifacts: string[] = [];
const cases: Array<{ id: string; status: string; report?: string; reused?: boolean; error?: string }> = [];
function verify(path: string, task: string) {
  const report = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(report.task, task);
  assert.equal(report.status, 'PASS');
  assert(report.cases.length > 0);
  assert(report.cases.every((c: { status: string }) => c.status === 'PASS'));
  assert.deepEqual(report.failures, []);
  assert.deepEqual(report.skips, []);
  assert.deepEqual(report.changedInputs, []);
  for (const [p, h] of Object.entries({ ...report.hashes, ...report.artifactHashes })) assert.equal(hashFile(p), h, p);
  return report;
}
for (const [id, script, args] of probes) {
  console.log('N05 render start', id);
  let path: string | undefined;
  try {
    const candidate = prior?.cases.find((c: { id: string; status: string }) => c.id === id && c.status === 'PASS');
    if (candidate?.report) {
      try {
        assert.equal(hashFile(candidate.report), prior.artifactHashes[candidate.report]);
        verify(candidate.report, id);
        path = candidate.report;
      } catch { /* Changed inputs require a current run. */ }
    }
    const reused = Boolean(path);
    if (!path) {
      const child = spawnSync(process.execPath, [scriptFor(script), ...args], { encoding: 'utf8', windowsHide: true, timeout: 900000, maxBuffer: 8 * 1024 * 1024 });
      const log = join(out, id + '-process.json');
      writeFileSync(log, JSON.stringify({ exit: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr }, null, 2));
      artifacts.push(log);
      const folder = child.stdout.match(/; ([^\r\n]+)\s*$/)?.[1];
      assert(folder, child.stdout + '\n' + child.stderr);
      path = join(folder, 'result.json');
      artifacts.push(path);
      assert.equal(child.status, 0, child.stdout + child.stderr);
      verify(path, id);
    } else artifacts.push(path);
    cases.push({ id, status: 'PASS', report: path, reused });
  } catch (error) { cases.push({ id, status: 'FAIL', report: path, error: error instanceof Error ? error.stack : String(error) }); }
  writeFileSync(join(out, 'progress.json'), JSON.stringify(cases, null, 2));
  console.log('N05 render', id, cases.at(-1)!.status);
}
const changedInputs = Object.entries(hashes).filter(([p, h]) => hashFile(p) !== h);
const status = cases.every(c => c.status === 'PASS') && !changedInputs.length ? 'PASS' : 'FAIL';
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'engine-rendering-camera-material/1', task: 'N05-01', scope: 'CURRENT_EXISTING_RENDERING_BASELINE_NOT_TASK_ACCEPTANCE', status, cases, hashes, sourceSnapshots, changedInputs, artifactHashes: Object.fromEntries([...new Set(artifacts)].map(p => [p, hashFile(p)])), rust: rust.report, resourceLod: 'NOT_DELIVERED', performanceQualification: 'NOT_RUN' }, null, 2));
console.log(JSON.stringify({ out, status, cases }));
assert.equal(status, 'PASS');
