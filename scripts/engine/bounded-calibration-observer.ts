import assert from 'node:assert/strict';
import { boundLifecycleObserver } from './bounded-lifecycle-observer.ts';

/** Apply the existing bounded-history method to both calibration arms without
 * changing historical scripts or their recorded measurement semantics. */
export function boundCalibrationObserver(original: string, arm: 'active' | 'idle') {
  let source = original;
  const edits: { before: string; after: string }[] = [];
  function replace(before: string, after: string) {
    assert.equal(source.split(before).length, 2, 'Calibration anchor changed: ' + before);
    source = source.replace(before, () => after);
    edits.push({ before, after });
  }
  if (arm === 'idle') {
    replace('const row={schedulingVersion:2,', 'const sample={schedulingVersion:2,');
    replace("cycles.push(row);write('cycle-'+cycle,row);", "cycles.push(sample);write('cycle-'+cycle,sample);");
    replace("const tree=async(label='unlabelled')=>{", "let lastProcessObservationElapsedMs=0;\nconst tree=async(label='unlabelled')=>{");
    replace('assert.equal(value.rootBirth,rootBirth);return value;',
      'assert.equal(value.rootBirth,rootBirth);lastProcessObservationElapsedMs=attempts.at(-1).completedAt-attempts[0].startedAt;return value;');
    replace("const beforeCloseTree=await tree('before-close-'+cycle),beforeCloseMain=",
      "const beforeCloseTree=await tree('before-close-'+cycle),beforeCloseObserverElapsedMs=lastProcessObservationElapsedMs,beforeCloseMain=");
    replace("const beforeCloseObserver=processObservations.find(o=>o.label==='before-close-'+cycle);const beforeCloseObserverElapsedMs=beforeCloseObserver.attempts.at(-1).completedAt-beforeCloseObserver.attempts[0].startedAt;",
      '// The before-close query duration was captured before the after-close query.');
  } else {
    assert.equal(arm, 'active');
  }
  const bounded = boundLifecycleObserver(source);
  return { source: bounded.source, edits: [...edits, ...bounded.edits] };
}
