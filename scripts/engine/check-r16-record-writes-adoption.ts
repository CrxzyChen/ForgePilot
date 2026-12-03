import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { hashFile, runEngineGate } from './evidence.ts';
import { ownedProcessObserverSource } from './owned-process-observer-source.ts';
import { perRecordObserverSource, reconstructLifecycleRecords } from './lifecycle-record-writes.ts';
import { readObservedCanvasPixels, retireObservedCanvasPixels } from './ui2-canvas-observer.ts';

const contract = 'docs/testing/R16-RECORD-WRITES-ADOPTION.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.source.snapshot), spec.source.sha256);
const source = 'artifacts/engine-functional/r16-ui-audio-workbench-lifecycle/run-V0sDZP';
const cyclePath = join(source, 'cycles.json'), observationPath = join(source, 'process-observations.json');
const cycles = JSON.parse(readFileSync(cyclePath, 'utf8'));
const observations = JSON.parse(readFileSync(observationPath, 'utf8'));
assert.equal(cycles.length, 30); assert.equal(observations.length, 61);
const base = resolve('artifacts/engine-functional/r16-record-writes-adoption');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'replay-'));
const files: string[] = [];
const fixture = (cycleValues = cycles, observationValues = observations) => {
  const dir = mkdtempSync(join(out, 'records-'));
  for (const row of cycleValues) writeFileSync(join(dir, `cycle-${row.cycle}.json`), JSON.stringify(row, null, 2));
  for (const row of observationValues) for (const sample of row.attempts)
    writeFileSync(join(dir, `process-observation-${row.observation}-${sample.attempt}.json`),
      JSON.stringify({ observation: row.observation, label: row.label, sample }, null, 2));
  return dir;
};
await runEngineGate('R16', spec.identity, 'record-writes-adoption', 'LOSSLESS_RECORD_WRITER_NOT_PRODUCT_MEMORY_QUALIFICATION', [
  { id: 'generated-probe-only-two-write-calls-change-original-assertions-retained', run() {
    const before = readFileSync(spec.source.snapshot, 'utf8').replaceAll('\r\n', '\n');
    const after = readFileSync(spec.source.path, 'utf8').replaceAll('\r\n', '\n');
    const generate = (text: string) => {
      const start = text.indexOf('writeFileSync(\n  entry,\n  `');
      const end = text.indexOf('\n`,\n);\nfiles.push(entry);', start);
      assert(start >= 0 && end > start);
      return runInNewContext(text.slice(start + 'writeFileSync(\n  entry,\n  '.length, end + 2), {
        out: 'out', root: 'root', appRoot: 'app', dpi: 1, repetition: 1,
        resolve, ownedProcessObserverSource, perRecordObserverSource,
        readObservedCanvasPixels, retireObservedCanvasPixels,
      }) as string;
    };
    const original = generate(before), current = generate(after);
    let reversed = current;
    for (const [oldText, newText] of [
      ["write('process-observations',processObservations)", "write('process-observation-'+observation+'-'+attempt,{observation,label,sample})"],
      ["write('cycles',cycles)", "write('cycle-'+cycle,sample)"],
    ]) {
      assert.equal(original.split(oldText!).length, 2);
      assert.equal(reversed.split(newText!).length, 2);
      reversed = reversed.replace(newText!, oldText!);
    }
    assert.equal(reversed, original);
    const budgetStart = '      id: "all30-post-close-process-tree-growth-and-close-budgets",';
    assert.equal(after.slice(after.indexOf(budgetStart)), before.slice(before.indexOf(budgetStart)));
    const gateStart = '        assert.equal(ran.exit, 0, JSON.stringify(result));';
    const gateEnd = '\n    },\n    {\n      id: "all30-post-close';
    assert.equal(after.slice(after.indexOf(gateStart), after.indexOf(gateEnd)),
      before.slice(before.indexOf(gateStart), before.indexOf(gateEnd)));
    for (const [name, text] of [['original-probe.mjs', original], ['current-probe.mjs', current]]) {
      const path = join(out, name!); writeFileSync(path, text!); files.push(path);
    }
    assert.throws(() => perRecordObserverSource(''), /Expected one observer write/);
    assert.throws(() => perRecordObserverSource(ownedProcessObserverSource('observer').repeat(2)), /Expected one observer write/);
    return { exactReverse: true, originalFunctionalAndBudgetAssertions: true };
  } },
  { id: 'complete-original-thirty-cycles-sixty-one-observations-byte-identical', run() {
    const dir = fixture(), result = reconstructLifecycleRecords(dir);
    assert.deepEqual(result, { cycles: 30, observations: 61, attempts: observations.reduce((n: number, r: { attempts: unknown[] }) => n + r.attempts.length, 0) });
    assert.deepEqual(readFileSync(join(dir, 'cycles.json')), readFileSync(cyclePath));
    assert.deepEqual(readFileSync(join(dir, 'process-observations.json')), readFileSync(observationPath));
    return { ...result, exactCanonicalBytes: true, directory: dir };
  } },
  { id: 'partial-prefix-and-all-failed-retry-attempts-preserved', run() {
    const attempts = [0, 1, 2].map(attempt => ({ attempt, error: 'fixture-error-' + attempt, stdout: '', stderr: 'retained' }));
    const rows = [{ observation: 0, label: 'initial', attempts }];
    const dir = fixture(cycles.slice(0, 2), rows);
    assert.deepEqual(reconstructLifecycleRecords(dir), { cycles: 2, observations: 1, attempts: 3 });
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'process-observations.json'), 'utf8')), rows);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'cycles.json'), 'utf8')), cycles.slice(0, 2));
    assert.deepEqual(reconstructLifecycleRecords(fixture([], [])), { cycles: 0, observations: 0, attempts: 0 });
    assert.throws(() => reconstructLifecycleRecords(dir), /EEXIST/);
    return { partialCycles: 2, retainedFailedAttempts: 3, emptyPrefix: true, overwriteRejected: true };
  } },
  { id: 'gaps-noncanonical-duplicates-label-corruption-and-malformed-json-rejected-with-raw-evidence', run() {
    const row = { observation: 0, label: 'initial', sample: { attempt: 0, stdout: 'original', error: null } };
    const vectors: Array<Record<string, unknown>> = [
      { 'cycle-1.json': { cycle: 1 } },
      { 'cycle-00.json': { cycle: 0 } },
      { 'cycle-0.json': { cycle: 0 }, 'cycle-00.json': { cycle: 0 } },
      { 'process-observation-1-0.json': { ...row, observation: 1 } },
      { 'process-observation-0-1.json': { ...row, sample: { attempt: 1 } } },
      { 'process-observation-0-0.json': row, 'process-observation-00-0.json': row },
      { 'process-observation-0-0.json': row, 'process-observation-0-1.json': { ...row, label: 'changed', sample: { attempt: 1 } } },
      { 'process-observation-0-3.json': { ...row, sample: { attempt: 3 } } },
      { 'process-observation-0-0.json': { ...row, extra: true } },
      { 'process-observation-0-0.json': { ...row, sample: null } },
      { 'process-observation-0-0.json': '{broken' },
    ];
    for (const vector of vectors) {
      const dir = fixture([], []);
      for (const [name, value] of Object.entries(vector))
        writeFileSync(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
      const hashes = Object.fromEntries(readdirSync(dir).map(name => [name, hashFile(join(dir, name))]));
      assert.throws(() => reconstructLifecycleRecords(dir));
      assert(!existsSync(join(dir, 'cycles.json')) && !existsSync(join(dir, 'process-observations.json')));
      for (const [name, hash] of Object.entries(hashes)) assert.equal(hashFile(join(dir, name)), hash);
    }
    return { negatives: vectors.length, rawEvidenceUnchanged: true };
  } },
], [process.argv[1]!, contract, spec.source.path, spec.source.snapshot, cyclePath, observationPath,
  'scripts/engine/lifecycle-record-writes.ts', 'scripts/engine/owned-process-observer-source.ts',
  'scripts/engine/ui2-canvas-observer.ts', 'scripts/engine/evidence.ts'], () => [
    ...files, ...readdirSync(out, { recursive: true, withFileTypes: true })
      .filter(e => e.isFile()).map(e => join(e.parentPath, e.name)),
  ]);
