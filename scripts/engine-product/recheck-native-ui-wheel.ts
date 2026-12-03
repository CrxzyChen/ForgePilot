import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';

const baseline = process.argv[2]!, before = JSON.parse(readFileSync(baseline, 'utf8'));
const id = 'ordinary-window-wheel-24-clipping-and-retirement';
assert.equal(before.status, 'FAIL'); assert.equal(before.failures.length, 1); assert.equal(before.failures[0].id, id);
assert.match(before.failures[0].error, /Owned window observation timed out/);
assert.deepEqual(before.changedInputs, []);
for (const [p, h] of Object.entries({ ...before.hashes, ...before.artifactHashes })) assert.equal(hashFile(p), h, p);
const processPath = Object.keys(before.artifactHashes).find(p => p.replaceAll('\\', '/').endsWith('/wheel-24/process.json')); assert(processPath);
const processBefore = JSON.parse(readFileSync(processPath, 'utf8')), command = processBefore.command as string[];
assert.equal(command[0], 'python'); assert.equal(command[7], '24'); assert.equal(command.length, 8);
const trace = readFileSync(join(command[6]!, 'stderr.txt'), 'utf8').split('\n').flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
assert(trace.some(row => row.stage === 'cancel-completed' && row.details.scheduleOverloaded === true));
mkdirSync('artifacts/engine-product/N05', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N05/native144-wheel24-')), capture = join(out, 'capture'); mkdirSync(capture);
const hashes = { ...before.hashes, [baseline]: hashFile(baseline), [processPath]: hashFile(processPath), [import.meta.filename]: hashFile(import.meta.filename), 'docs/development/contracts/N05-GAME-UI-TEXT-FOCUS.md': hashFile('docs/development/contracts/N05-GAME-UI-TEXT-FOCUS.md') };
const replay = [...command]; replay[6] = capture;
const child = spawnSync(replay[0]!, replay.slice(1), { encoding: 'utf8', windowsHide: true, timeout: 90000, maxBuffer: 4 * 1024 * 1024 });
writeFileSync(join(out, 'process.json'), JSON.stringify({ command: replay, exit: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr }, null, 2));
const cases: Array<{ id: string; status: string; details?: unknown; error?: string }> = [];
try {
  assert(!child.error, child.error?.message); assert.equal(child.status, 0, child.stdout + child.stderr);
  const path = join(capture, 'result.json'), r = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(r.status, 'PASS'); assert.equal(r.dpi, 1.5); assert.deepEqual(r.failures, []); assert.deepEqual(r.skips, []);
  assert.equal(r.wheel.target, 24);
  assert.deepEqual(r.cases.map((c: { id: string }) => c.id), ['posted-wheel-no-game-input', 'scrolled-half-open-bottom-is-game-input', 'scrolled-clipped-top-is-ui-input', 'scrolled-last-physical-pixel-is-ui-input', 'actual-wheel-retained-range-and-half-open-clips']);
  assert(r.cases.every((c: { status: string }) => c.status === 'PASS'));
  assert.equal(r.monitorSelection.verifiedWindowDpi, 144);
  cases.push({ id, status: 'PASS', details: { receipt: path, dpi: r.dpi, wheel: r.wheel, cases: r.cases.map((c: { id: string }) => c.id) } });
} catch (e) { cases.push({ id, status: 'FAIL', error: e instanceof Error ? e.stack : String(e) }); }
const changedInputs = Object.entries(hashes).filter(([p, h]) => hashFile(p) !== h), failures = cases.filter(c => c.status === 'FAIL');
const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const status = failures.length || changedInputs.length ? 'FAIL' : 'PASS';
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'engine-native144-wheel24-recheck/1', status, cases, baseline, preservedFailure: 'Original native144 window entered scheduleOverloaded at Tick130. Original 8-case suite remains FAIL; this is a separate unchanged-case functional observation, not sustained timing qualification.', hashes, artifactHashes: Object.fromEntries(files.map(p => [p, hashFile(p)])), changedInputs, failures, skips: [], performanceQualification: 'NOT_RUN' }, null, 2));
console.log(JSON.stringify({ out, status })); if (status !== 'PASS') process.exitCode = 1;
