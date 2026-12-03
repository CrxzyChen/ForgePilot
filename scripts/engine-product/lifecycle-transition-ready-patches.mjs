import {lifecycleTransitionPatches as scopedPatches} from './lifecycle-transition-scoped-patches.mjs';

/** Wait for a successful first frame without masking original readiness errors. */
export function lifecycleTransitionPatches() {
 const patches=scopedPatches();
 for(const edits of Object.values(patches))
  for(const edit of edits) edit[1]=edit[1].replaceAll('runtime-presentation-transition-scoped.candidate.ts','runtime-presentation-transition-ready.candidate.ts')
   .replace('activity("draw-failed",snapshot)','failed("draw-failed",snapshot)')
   .replace('activity("prepare-failed",snapshot)','failed("prepare-failed",snapshot)');
 return patches;
}
