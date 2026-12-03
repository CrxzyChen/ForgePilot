import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';

const scheduled = 'artifacts/engine-functional/r16-scheduled-audio-cohort/product-adopted-1shhxl5r/actual-default-plnd9xir/cases.ts';
const ui = 'scripts/engine/check-r16-studio-audio-ui.ts';
const method = join(dirname(scheduled), 'method.json');
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const read = p => JSON.parse(readFileSync(p, 'utf8'));
const previous = read('artifacts/engine-functional/R16/audio2-scheduled-web-device/run-RkC4G8/result.json');
assert.equal(sha(scheduled), previous.hashes[resolve(scheduled)]);
const base = resolve('artifacts/engine-functional/r16-current-renderer-audio'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
// File-URL imports in the original generated scheduled driver are executed by
// Node unchanged. Explicit production entries bind its runtime dependencies.
const deps = await build({ entryPoints: [ui, 'scripts/engine/ui-audio-target-fixture.ts', 'studio/compiler/native-audio-v2.ts', 'studio/electron/renderer/native-audio-output-v2.ts', 'studio/electron/renderer/native-audio-web-device-v2.ts', 'studio/electron/renderer/use-native-studio-audio.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const sources = [...new Set([process.argv[1], scheduled, ui, method, 'docs/testing/R16-CURRENT-DEFAULT-SCHEDULED-WEB-DEVICE.json', 'docs/design/R16-STUDIO-AUDIO-HOST-CONTRACT.json', 'fixtures/engine/runtime/audio2-player-reference.json', 'package-lock.json', process.execPath, 'node_modules/electron/dist/electron.exe', 'node_modules/electron/package.json', ...Object.keys(deps.metafile.inputs)])];
const hashes = Object.fromEntries(sources.map(p => [p, sha(p)]));
const jobs = [{ name: 'scheduled-default', actor: scheduled, args: [], task: 'audio2-scheduled-web-device' }, ...[1, 1.5, 2].map(dpi => ({ name: `hook-dpi-${dpi}`, actor: ui, args: [String(dpi)], task: `studio-audio-ui-dpi-${dpi}` }))];
const preactor = join(out, 'preactor.json');
writeFileSync(preactor, JSON.stringify({ identity: 'r16-current-renderer-audio/1', status: 'FROZEN_BEFORE_ACTORS', jobs, hashes, originalScriptsChanged: false, scope: 'Current actual default WebAudio scheduled starts and actual Hook/toolbar at three process-local deviceScaleFactor settings. Injected publications; not full Workbench, physical loopback, distinct outputs, OS DPI or performance qualification.', qualification: 'NOT_RUN', formalAdmission: false }, null, 2));
console.log(JSON.stringify({ root: out, status: 'FROZEN_BEFORE_ACTORS' }));
const results = [];
for (const job of jobs) {
  const gateBase = resolve('artifacts/engine-functional/R16', job.task); mkdirSync(gateBase, { recursive: true });
  const before = new Set(readdirSync(gateBase));
  const child = spawnSync(process.execPath, [job.actor, ...job.args], { windowsHide: true, encoding: 'utf8', timeout: 65000, maxBuffer: 4 * 1024 * 1024 });
  const log = join(out, `${job.name}-process.json`);
  writeFileSync(log, JSON.stringify({ command: [process.execPath, job.actor, ...job.args], status: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr }, null, 2));
  const fresh = readdirSync(gateBase).filter(p => !before.has(p));
  assert.equal(fresh.length, 1);
  const receipt = join(gateBase, fresh[0], 'result.json');
  const gate = read(receipt);
  for (const [p, h] of Object.entries({ ...gate.hashes, ...gate.artifactHashes })) assert.equal(sha(p), h, p);
  const row = { name: job.name, processExit: child.status, receipt, receiptSha256: sha(receipt), log, logSha256: sha(log), status: gate.status, cases: gate.cases, failures: gate.failures, skips: gate.skips, changedInputs: gate.changedInputs };
  results.push(row); console.log(JSON.stringify({ name: row.name, status: row.status, receipt }));
  if (child.status !== 0 || gate.status !== 'PASS') break;
}
const changedInputs = Object.entries(hashes).filter(([p, h]) => sha(p) !== h);
const status = results.length === jobs.length && results.every(r => r.processExit === 0 && r.status === 'PASS' && r.failures.length === 0 && r.skips.length === 0 && r.changedInputs.length === 0) && changedInputs.length === 0 ? 'PASS' : 'FAIL';
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'r16-current-renderer-audio/1', status, results, hashes, changedInputs, preactorSha256: sha(preactor), qualification: 'NOT_RUN', formalAdmission: false }, null, 2));
console.log(JSON.stringify({ result: join(out, 'result.json'), status, jobs: results.length, qualification: 'NOT_RUN' }));
if (status !== 'PASS') process.exitCode = 1;
