import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'vite';
import { hashFile, runEngineGate } from './evidence.ts';
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const sourcePath = process.argv[2]!;
const count = Number(process.argv[3] ?? 6); assert([6, 30].includes(count));
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.cases[0].status, 'PASS'); assert.deepEqual(source.changedInputs, []);
for (const [p, h] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(p), h, p);
const prior = dirname(source.cases[0].details.receipt);
const base = resolve('artifacts/engine-functional/r16-safe-copy-plan-workbench'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), appRoot = join(out, 'app'), root = join(out, 'project');
cpSync(join(prior, 'project'), root, { recursive: true });
mkdirSync(join(appRoot, 'dist/electron'), { recursive: true });
for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets']) symlinkSync(resolve(name), join(appRoot, name), 'junction');
for (const entry of readdirSync(join(prior, 'app/dist/electron'), { withFileTypes: true })) {
  if (entry.name === 'preload') continue;
  const from = join(prior, 'app/dist/electron', entry.name), to = join(appRoot, 'dist/electron', entry.name);
  if (entry.isDirectory()) symlinkSync(from, to, 'junction'); else cpSync(from, to);
}
const relayPath = resolve('studio/electron/full-state-relay.ts');
const relayOriginal = readFileSync(relayPath, 'utf8');
const editsPath = 'scripts/engine/r16-safe-cached-copy-plan-source.json';
const moduleEdits = JSON.parse(readFileSync(editsPath, 'utf8')).edits;
let candidate = relayOriginal;
for (const edit of moduleEdits) { assert.equal(candidate.split(edit.before).length, 2); candidate = candidate.replace(edit.before, () => edit.after); }
const candidatePath = join(out, 'candidate-full-state-relay.ts'); writeFileSync(candidatePath, candidate);
let substituted = 0;
await build({ configFile: false, logLevel: 'error', plugins: [{ name: 'diagnostic-full-state-payload-reuse',
  load(id) { if (resolve(id) === relayPath) { substituted++; return candidate; } },
}], build: { outDir: join(appRoot, 'dist/electron/preload'), emptyOutDir: true, target: 'node22', sourcemap: true,
  lib: { entry: resolve('studio/electron/preload.ts'), formats: ['cjs'], fileName: () => 'preload.cjs' },
  rolldownOptions: { external: (id: string) => id === 'electron' || id === 'typescript' || id.startsWith('node:') },
} });
assert.equal(substituted, 1);
const originalPath = join(prior, 'probe.mjs'); let probe = readFileSync(originalPath, 'utf8');
const probeEdits: Array<{ before: string; after: string }> = [];
function change(before: string, after: string) { assert.equal(probe.split(before).length, 2); probe = probe.replace(before, () => after); probeEdits.push({ before, after }); }
const paths = probe.split('\n').find(line => line.startsWith('const out='))!;
change(paths, `const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};`);
if (count !== 30) {
  change('for(let cycle=0;cycle<30;cycle++){', `for(let cycle=0;cycle<${count};cycle++){`);
  change('total:30,ticks:', `total:${count},ticks:`);
  change('same-real-Workbench-parent-30-cycles120-', `same-real-Workbench-parent-${count}-cycles120-`);
}
change("scope:'Mixed UI200/audio32", "scope:'EXPERIMENTAL PRELOAD PAYLOAD REUSE; not product adoption or qualification. Mixed UI200/audio32");
const entry = join(out, 'probe.mjs'); writeFileSync(entry, probe);
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true }); assert.equal(syntax.status, 0, syntax.stderr);
const manifest = join(out, 'specialization.json'); writeFileSync(manifest, JSON.stringify({ sourcePath, originalPath, originalSha256: hashFile(originalPath),
  candidateProbe: entry, candidateProbeSha256: hashFile(entry), probeEdits, relayPath, relaySha256: hashFile(relayPath), candidatePath, candidateSha256: hashFile(candidatePath), moduleEdits,
  unchangedBuildRoot: join(prior, 'app/dist/electron'), preloadBuild: 'Same Vite preload configuration with one exact source substitution', count, productChange: false }, null, 2));
const electron = createRequire(import.meta.url)('electron') as string;
const files = () => {
  const result: string[] = [];
  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || entry.name === 'user-data' || entry.name === 'project') continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path); else if (entry.isFile()) result.push(path);
    }
  }
  walk(out); return result;
};
await runEngineGate('R16', 'r16-safe-copy-plan-workbench/1', `safe-copy-plan-workbench-${count}`, 'EXPERIMENTAL_COMPLETE_WORKLOAD_NOT_PRODUCT_QUALIFICATION', [
  { id: 'original-workload-and-retirement', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; child.stdout.on('data', b => { stdout += b; process.stdout.write(b); }); child.stderr.on('data', b => { stderr += b; });
    const timer = setTimeout(() => child.kill(), 900000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, stdout, stderr }, null, 2));
    reconstructLifecycleRecords(out);
    const raw = JSON.parse(readFileSync(join(out, 'workbench-result.json'), 'utf8'));
    assert.equal(exit, 0, JSON.stringify(raw)); assert.equal(raw.status, 'PASS'); assert.equal(raw.cycles, count); assert.deepEqual(raw.errors, []);
    return { output: out, receipt: join(out, 'workbench-result.json'), manifest, cycles: count };
  } },
  { id: 'unchanged-every-close-32MiB-and-2000ms-budget', run() {
    const rows = JSON.parse(readFileSync(join(out, 'cycles.json'), 'utf8')); assert.equal(rows.length, count);
    const warm = rows[0].afterCloseTree.rssBytes;
    const growth = rows.map((r: { afterCloseTree: { rssBytes: number }; closeMs: number }) => (r.afterCloseTree.rssBytes - warm) / 1048576);
    const report = { status: growth.every((v: number) => v <= 32) && rows.every((r: { afterCloseTree: { rssBytes: number }; closeMs: number }) => r.closeMs <= 2000) ? 'PASS' : 'FAIL',
      maxGrowthMiB: Math.max(...growth), finalGrowthMiB: growth.at(-1), maxCloseMs: Math.max(...rows.map((r: { afterCloseTree: { rssBytes: number }; closeMs: number }) => r.closeMs)), growth, budgetMiB: 32, closeBudgetMs: 2000, qualification: 'NOT_RUN' };
    writeFileSync(join(out, 'memory-budget.json'), JSON.stringify(report, null, 2));
    assert.equal(report.status, 'PASS', JSON.stringify(report)); return report;
  } },
], [...new Set([process.argv[1]!, sourcePath, originalPath, relayPath, editsPath, candidatePath, entry, manifest, electron,
  'docs/testing/R16-SAFE-COPY-PLAN-WORKBENCH.json', 'scripts/engine/lifecycle-record-writes.ts', 'scripts/engine/r16-cached-copy-plan.ts', 'scripts/engine/r16-safe-copy-transport.ts', ...Object.keys(source.hashes), ...Object.keys(source.artifactHashes),
  ...readdirSync(join(appRoot, 'dist/electron/preload'), { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name))])], files);
