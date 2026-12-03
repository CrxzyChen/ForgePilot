import assert from 'node:assert/strict';

/** Opt-in measurement-method specialization. Historical collectors stay intact.
 * Complete records are still written by the original per-record writer; only
 * scalar totals survive in the measured process after each iteration.
 */
export function boundLifecycleObserver(original: string) {
  assert(original.includes("write('cycle-'+cycle,sample)"), 'Per-cycle writer required');
  assert(original.includes("write('process-observation-'+observation+'-'+attempt,{observation,label,sample})"), 'Per-attempt writer required');
  const edits = [
    { before: 'cycles=[];', after: 'cycles={length:0,frames:0,ticks:0};' },
    { before: 'cycles.push(sample);', after: 'cycles.length++;cycles.frames+=sample.completedFrames;cycles.ticks+=sample.committedTicks;' },
    { before: 'frames:cycles.reduce((n,c)=>n+c.completedFrames,0)', after: 'frames:cycles.frames' },
    { before: 'ticks:cycles.reduce((n,c)=>n+c.committedTicks,0)', after: 'ticks:cycles.ticks' },
    { before: 'const processObservations=[];let rootBirth;', after: 'let processObservationCount=0;let rootBirth;' },
    { before: 'const observation=processObservations.length,attempts=[];processObservations.push({observation,label,attempts});', after: 'const observation=processObservationCount++,attempts=[];' },
  ];
  let source = original;
  for (const edit of edits) {
    assert.equal(source.split(edit.before).length, 2, 'Observer specialization anchor changed: ' + edit.before);
    source = source.replace(edit.before, edit.after);
  }
  assert(!source.includes('processObservations'), 'Unconverted process-history consumer');
  assert(!source.includes('cycles.push(') && !source.includes('cycles.reduce('), 'Unconverted cycle-history consumer');
  return { source, edits };
}
