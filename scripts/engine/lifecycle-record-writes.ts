import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Keep the shared observer and its retained data unchanged. */
export function perRecordObserverSource(source: string): string {
  const before = "write('process-observations',processObservations)";
  assert.equal(source.split(before).length, 2, 'Expected one observer write');
  return source.replace(before,
    "write('process-observation-'+observation+'-'+attempt,{observation,label,sample})");
}

type Attempt = { attempt: number; [key: string]: unknown };
type Observation = { observation: number; label: string; attempts: Attempt[] };

/** Call only after the measured child has terminated. Partial prefixes are data,
 * not successful runs; the original gate still requires all thirty cycles. */
export function reconstructLifecycleRecords(out: string) {
  const names = readdirSync(out);
  const cycleNames = names.filter(name => /^cycle-\d+[.]json$/.test(name));
  const cycles = cycleNames.map(name => {
    const row = JSON.parse(readFileSync(join(out, name), 'utf8'));
    assert(Number.isSafeInteger(row.cycle) && row.cycle >= 0);
    assert.equal(name, `cycle-${row.cycle}.json`, 'Noncanonical cycle record');
    return row;
  }).sort((a, b) => a.cycle - b.cycle);
  cycles.forEach((row, index) => assert.equal(row.cycle, index, 'Missing cycle record'));

  const observationNames = names.filter(name => /^process-observation-.*[.]json$/.test(name));
  const grouped = new Map<number, Observation>();
  for (const name of observationNames) {
    const row = JSON.parse(readFileSync(join(out, name), 'utf8'));
    assert.deepEqual(Object.keys(row).sort(), ['label', 'observation', 'sample']);
    assert(Number.isSafeInteger(row.observation) && row.observation >= 0);
    assert.equal(typeof row.label, 'string');
    assert(row.sample && typeof row.sample === 'object' && !Array.isArray(row.sample));
    assert(Number.isInteger(row.sample.attempt) && row.sample.attempt >= 0 && row.sample.attempt < 3);
    assert.equal(name, `process-observation-${row.observation}-${row.sample.attempt}.json`,
      'Noncanonical observation record');
    const aggregate: Observation = grouped.get(row.observation) ?? {
      observation: row.observation, label: row.label, attempts: [],
    };
    assert.equal(aggregate.label, row.label, 'Observation label changed');
    aggregate.attempts.push(row.sample);
    grouped.set(row.observation, aggregate);
  }
  const observations = [...grouped.values()].sort((a, b) => a.observation - b.observation);
  observations.forEach((row, index) => {
    assert.equal(row.observation, index, 'Missing observation record');
    row.attempts.sort((a, b) => a.attempt - b.attempt);
    row.attempts.forEach((attempt, i) => assert.equal(attempt.attempt, i, 'Missing or duplicate attempt'));
  });
  // Validate both streams before creating aggregates. Never overwrite old evidence.
  for (const [name, value] of [['cycles', cycles], ['process-observations', observations]] as const)
    writeFileSync(join(out, name + '.json'), JSON.stringify(value, null, 2), { flag: 'wx' });
  return { cycles: cycles.length, observations: observations.length, attempts: observationNames.length };
}
