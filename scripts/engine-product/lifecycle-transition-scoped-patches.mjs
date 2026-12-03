import assert from 'node:assert/strict';
import {lifecycleTransitionPatches as previousPatches} from './lifecycle-transition-candidate-patches.mjs';

/** Preserve the prior candidate, correcting initial visibility and stale owner cleanup. */
export function lifecycleTransitionPatches() {
 const patches=previousPatches();
 for(const edits of Object.values(patches))
  for(const edit of edits) edit[1]=edit[1].replaceAll('runtime-presentation-transition.candidate.ts','runtime-presentation-transition-scoped.candidate.ts');
 const viewport=patches['EngineViewport.tsx'];
 const lifecycle=viewport.find(([before])=>before==='  const presentationScheduler = useRef<');
 assert(lifecycle);
 lifecycle[1]=`  useEffect(() => {
    const owner={sessionId:snapshot.sessionId,generation:snapshot.generation};
    return()=>presentationTransition?.activity("viewport-detached",owner);
  },[presentationTransition,snapshot.sessionId,snapshot.generation]);
  const transitionWasVisible=useRef(false);
  useEffect(() => {
    if(!viewportVisible&&(transitionWasVisible.current||document.visibilityState!=="visible"))
      presentationTransition?.activity("viewport-hidden",snapshot);
    transitionWasVisible.current=viewportVisible;
  },[viewportVisible,presentationTransition,snapshot.sessionId,snapshot.generation]);
  const presentationScheduler = useRef<`;
 for(const edit of viewport) {
  edit[1]=edit[1].replace('activity("context-lost")','activity("context-lost",frameSource.getFrame())')
   .replace('activity("draw-failed")','activity("draw-failed",snapshot)')
   .replace('activity("prepare-failed")','activity("prepare-failed",snapshot)');
 }
 return patches;
}
