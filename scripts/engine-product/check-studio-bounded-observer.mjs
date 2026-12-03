import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileFunction } from 'node:vm';
import ts from 'typescript';
import { boundLifecycleObserver } from '../engine/bounded-lifecycle-observer.ts';
import { reconstructLifecycleRecords } from '../engine/lifecycle-record-writes.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
function assertions(source) {
  const file = ts.createSourceFile('probe.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS), calls = [];
  function visit(node) {
    if (ts.isCallExpression(node) && /^assert(?:\.|$)/u.test(node.expression.getText(file))) calls.push(node.getText(file));
    ts.forEachChild(node, visit);
  }
  visit(file); return calls;
}
function specialize(original) {
  const result = boundLifecycleObserver(original);
  const calls = assertions(original);
  assert(calls.length > 20);
  assert.deepEqual(assertions(result.source), calls);
  let reversed = result.source;
  for (const edit of [...result.edits].reverse()) {
    assert.equal(reversed.split(edit.after).length, 2);
    reversed = reversed.replace(edit.after, edit.before);
  }
  assert.equal(reversed, original);
  return { ...result, preservedAssertCalls: calls.length };
}

if (process.argv[2] === '--specialize') {
  const input = resolve(process.argv[3]), output = resolve(process.argv[4]);
  const result = specialize(readFileSync(input, 'utf8'));
  writeFileSync(output, JSON.stringify({ ...result, original: input, originalSha256: hashFile(input) }), { flag: 'wx' });
} else {
  const candidatePath = resolve(process.argv[2]), candidate = read(candidatePath);
  const prior = resolve('artifacts/engine-product/N08/studio-memory-matrix-j0kg4hy4/repetition-1');
  const source = readFileSync(candidate.entry, 'utf8'), bounded = specialize(source);
  assert(source.includes('for(let cycle=0;cycle<39;cycle++){'));
  const cycles = read(join(prior, 'cycles.json')), observations = read(join(prior, 'process-observations.json'));
  assert.equal(cycles.length, 39); assert.equal(observations.length, 79);
  const inputs = [process.argv[1], process.execPath, candidatePath, candidate.entry,
    'scripts/engine/bounded-lifecycle-observer.ts', 'scripts/engine/lifecycle-record-writes.ts',
    'docs/development/contracts/N08-STUDIO-BOUNDED-OBSERVER.md',
    join(prior, 'cycles.json'), join(prior, 'process-observations.json')];
  const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-observer-parity-'));
  writeFileSync(join(out, 'specialization.json'), JSON.stringify(bounded, null, 2));
  const artifacts = [join(out, 'specialization.json')], results = {};
  const sequences = [
    ...cycles.map(row => join(prior, `cycle-${row.cycle}.json`)),
    ...observations.flatMap(row => row.attempts.map(a => join(prior, `process-observation-${row.observation}-${a.attempt}.json`))),
  ];
  inputs.push(...sequences);
  const inputHashes = Object.fromEntries(inputs.map(path => [resolve(path), hashFile(path)]));
  // These keeper statements are extracted from the actual actor, not a model of it.
  function keeper(text, mode) {
    const init = text.match(/cycles=(\[\]|\{length:0,frames:0,ticks:0\});/u)?.[0];
    assert(init);
    const statements = mode === 'baseline' ? [
      'const processObservations=[];let rootBirth;',
      'cycles.push(sample);',
      'const observation=processObservations.length,attempts=[];processObservations.push({observation,label,attempts});',
      'cycles.reduce((n,c)=>n+c.completedFrames,0)', 'cycles.reduce((n,c)=>n+c.committedTicks,0)',
    ] : [
      'let processObservationCount=0;let rootBirth;',
      'cycles.length++;cycles.frames+=sample.completedFrames;cycles.ticks+=sample.committedTicks;',
      'const observation=processObservationCount++,attempts=[];', 'cycles.frames', 'cycles.ticks',
    ];
    for (const statement of statements) assert(text.includes(statement), statement);
    return compileFunction(`const ${init}${statements[0]}return {
      cycle(sample){${statements[1]}},
      observation(label,samples){${statements[2]}for(const sample of samples)attempts.push(sample);return observation;},
      stats(){return {cycles:cycles.length,frames:${statements[3]},ticks:${statements[4]},
        retainedCycles:Array.isArray(cycles)?cycles.length:0,
        retainedObservations:typeof processObservations==='undefined'?0:processObservations.length};}
    };`)();
  }
  await runEngineGate('N08', 'engine-studio-bounded-observer/1', 'studio-bounded-observer', 'PARTIAL', [
    { id: 'current39-complete-record-parity-and-unchanged-assertions', async run() {
      for (const [mode, text] of [['baseline', source], ['bounded', bounded.source]]) {
        const directory = join(out, mode); mkdirSync(directory);
        const live = keeper(text, mode);
        const write = (name, row) => {
          const path = join(directory, name + '.json');
          writeFileSync(path, JSON.stringify(row, null, 2), { flag: 'wx' }); artifacts.push(path);
        };
        function observe(row) {
          const records = row.attempts.map(a => read(join(prior, `process-observation-${row.observation}-${a.attempt}.json`)));
          assert.equal(live.observation(row.label, records.map(r => r.sample)), row.observation);
          for (const r of records) write(`process-observation-${r.observation}-${r.sample.attempt}`, r);
        }
        observe(observations[0]);
        for (let i = 0; i < 39; i++) {
          observe(observations[1 + i * 2]); observe(observations[2 + i * 2]);
          const record = read(join(prior, `cycle-${i}.json`));
          live.cycle(record); write('cycle-' + i, record);
        }
        const reconstruction = reconstructLifecycleRecords(directory);
        assert.equal(reconstruction.cycles, 39); assert.equal(reconstruction.observations, 79);
        for (const name of ['cycles.json', 'process-observations.json']) {
          const path = join(directory, name); artifacts.push(path);
          assert.equal(readFileSync(path, 'utf8'), readFileSync(join(prior, name), 'utf8'));
        }
        const stats = live.stats();
        assert.equal(stats.cycles, 39); assert.equal(stats.frames, 4680);
        assert.equal(stats.ticks, cycles.reduce((sum, c) => sum + c.committedTicks, 0));
        assert.equal(stats.retainedCycles, mode === 'bounded' ? 0 : 39);
        assert.equal(stats.retainedObservations, mode === 'bounded' ? 0 : 79);
        results[mode] = stats;
      }
      for (const [path, hash] of Object.entries(inputHashes)) assert.equal(hashFile(path), hash, path);
      const path = join(out, 'parity.json');
      writeFileSync(path, JSON.stringify({ status: 'PASS', candidate: candidatePath, original: candidate.entry,
        originalSha256: hashFile(candidate.entry), inputHashes, stats: results, canonicalBytesEqual: true,
        preservedAssertCalls: bounded.preservedAssertCalls, qualification: 'NOT_RUN',
        scope: 'Current recorded workload keeper replay only; actual functional/numeric windows remain required' }, null, 2));
      artifacts.push(path); return { receipt: path, ...results };
    } },
  ], inputs, () => artifacts);
  console.log(JSON.stringify({ out }));
}
