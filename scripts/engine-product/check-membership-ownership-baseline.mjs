/** Execute the unchanged original assertions with the frozen pre-change module. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { hashFile } from '../engine/evidence.ts';
const require = createRequire(import.meta.url);
const source = resolve('scripts/engine/check-r18-render-transfer-ownership.mjs');
const beforePath = 'artifacts/engine-product/N08/publication-membership-before-71jql82c/result.json';
const before = JSON.parse(readFileSync(beforePath, 'utf8')).sources[0];
assert.equal(hashFile(before.snapshot), before.sha256);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/publication-membership-ownership-baseline-')), bundle = join(out, 'baseline.mjs');
let substitutions = 0, code = readFileSync(source, 'utf8');
const marker = '...frozen.sources.map(s=>s.source)'; assert.equal(code.split(marker).length, 2);
code = code.replace(marker, `...frozen.sources.map(s=>resolve(s.source)===${JSON.stringify(resolve(before.source))}?${JSON.stringify(resolve(before.snapshot))}:s.source),${JSON.stringify(resolve(beforePath))},${JSON.stringify(import.meta.filename)}`);
const built = await build({stdin: {contents: code, loader: 'js', resolveDir: dirname(source)}, outfile: bundle, platform: 'node', format: 'esm', bundle: true, external: ['esbuild'], metafile: true,
  plugins: [{name: 'frozen-publication-only', setup(build) {build.onLoad({filter: /native-runtime-publication\.ts$/}, args => {
    if (resolve(args.path) !== resolve(before.source)) return;
    substitutions++; return {contents: readFileSync(before.snapshot, 'utf8'), loader: 'ts', resolveDir: dirname(resolve(before.source))};
  });}}], logLevel: 'silent'});
assert.equal(substitutions, 1);
const binary = require('electron');
const child = spawnSync(binary, [bundle], {env: {...process.env, ELECTRON_RUN_AS_NODE: '1'}, windowsHide: true, encoding: 'utf8'});
writeFileSync(join(out, 'stdout.log'), child.stdout ?? ''); writeFileSync(join(out, 'stderr.log'), child.stderr ?? '');
const match = child.stdout?.match(/cases; (.+)/u); assert(match);
const reportPath = join(match[1].trim(), 'result.json'), report = JSON.parse(readFileSync(reportPath, 'utf8'));
assert.equal(child.status, 1); assert.equal(report.status, 'FAIL'); assert.equal(report.cases.length, 5);
assert.deepEqual(report.cases.map(row => row.status), ['FAIL', 'PASS', 'PASS', 'FAIL', 'PASS']);
assert(report.cases[0].error.includes('RUNTIME_PUBLICATION_IDENTITY'));
assert(report.cases[3].error.includes('126 !== 128'));
const inputs = Object.keys(built.metafile.inputs).filter(p => p !== '<stdin>').map(p => resolve(p) === resolve(before.source) ? before.snapshot : p);
const hashes = Object.fromEntries([...inputs, source, beforePath, before.snapshot, import.meta.filename, bundle, binary, reportPath, join(out, 'stdout.log'), join(out, 'stderr.log')].map(p => [p, hashFile(p)]));
const result = {identity: 'n08-publication-membership-ownership-baseline/1', status: 'SAME_TWO_FAILURES_REPRODUCED_BEFORE_CHANGE', qualification: 'NOT_RUN', report: reportPath,
  sourceSubstitution: before, originalAssertionsUnchanged: true, cases: report.cases, exitCode: child.status, hashes};
const path = join(out, 'result.json'); writeFileSync(path, JSON.stringify(result, null, 2)); console.log(JSON.stringify({path, status: result.status, report: reportPath}));
