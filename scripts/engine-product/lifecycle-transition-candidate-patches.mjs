import {resolve} from 'node:path';

/** Applied before existing diagnostic transforms; ordinary source files stay untouched. */
export function lifecycleTransitionPatches(){
 const helper=resolve('scripts/engine-product/runtime-presentation-transition.candidate.ts').replaceAll('\\','/');
 return{
  'workbench-runtime-store.ts':[
   ["import type { RuntimeSessionSummary }",`import {createRuntimePresentationTransition} from ${JSON.stringify(helper)};\nimport type { RuntimeSessionSummary }`],
   ['  let current = initial;','  const presentationTransition = createRuntimePresentationTransition(clock);\n  presentationTransition.observe(initial);\n  let current = initial;'],
   ['    if (pending !== undefined || presentation === current) return;','    if (presentationTransition.isHolding() || pending !== undefined || presentation === current) return;'],
   ['  const subscribe = (set:',`  presentationTransition.subscribe(() => {\n    if(presentationTransition.isHolding())cancelPresentation();else schedulePresentation(false);\n  });\n  const subscribe = (set:`],
   ['    getSnapshot: () => current,','    presentationTransition,\n    getSnapshot: () => current,'],
   ['      current = next;','      current = next;\n      presentationTransition.observe(next);\n      if(inputCommitted)presentationTransition.activity("committed-input");'],
  ],
  'viewport-presentation-scheduler.ts':[
   ['type Callbacks = {','type Callbacks = {\n  isSuspended?(): boolean;'],
   ['  const cancelTask = () => {','  let suspensionEpoch = 0;\n  const cancelTask = () => {'],
   ['if (disposed || task !== undefined || attempts >= 2 || !callbacks.canPrepare()) return;',
    'if (disposed || callbacks.isSuspended?.() || task !== undefined || attempts >= 2 || !callbacks.canPrepare()) return;'],
   ['if (disposed || frame !== undefined) return;','if (disposed || callbacks.isSuspended?.() || frame !== undefined) return;'],
   ['    task = clock.task(() => {\n      task = undefined;','    const token = suspensionEpoch;\n    task = clock.task(() => {\n      if(token!==suspensionEpoch)return;\n      task = undefined;'],
   ['      if (disposed) return;\n      attempts++;','      if (disposed || callbacks.isSuspended?.()) return;\n      attempts++;'],
   ['    frame = clock.frame(() => {\n      frame = undefined;','    const token = suspensionEpoch;\n    frame = clock.frame(() => {\n      if(token!==suspensionEpoch)return;\n      frame = undefined;'],
   ['      if (disposed) return;\n      cancelTask();','      if (disposed || callbacks.isSuspended?.()) return;\n      cancelTask();'],
   ['    request,\n    // Callers','    request,\n    suspend() { suspensionEpoch++; cancelTask(); if(frame!==undefined)clock.cancelFrame(frame); frame=undefined; },\n    // Callers'],
   ['    draw: () => current?.draw(),','    isSuspended: () => current?.isSuspended?.() ?? false,\n    draw: () => current?.draw(),'],
   ['    request: scheduler.request,','    request: scheduler.request,\n    suspend: scheduler.suspend,'],
  ],
  'EngineViewport.tsx':[
   ['type Props = {',`type RuntimePresentationTransition = import(${JSON.stringify(helper)}).RuntimePresentationTransition;\ntype Props = {\n  presentationTransition?: RuntimePresentationTransition;`],
   ['  frameSource,\n  mode,','  frameSource,\n  presentationTransition,\n  mode,'],
   ['  const presentationScheduler = useRef<','  useEffect(() => () => presentationTransition?.activity("viewport-detached"), [presentationTransition]);\n  useEffect(() => { if(!viewportVisible)presentationTransition?.activity("viewport-hidden"); }, [viewportVisible,presentationTransition]);\n  const presentationScheduler = useRef<'],
   ["      event.preventDefault();\n      disposeWebGl3D(webGlCanvas);",'      event.preventDefault();\n      presentationTransition?.activity("context-lost");\n      disposeWebGl3D(webGlCanvas);'],
   ['    const draw = () => {','    const draw = () => {\n      if(presentationTransition?.isHolding())return;'],
   ['          drawObservation?.success(snapshot, true);','          drawObservation?.success(snapshot, true);\n          presentationTransition?.presented(snapshot);'],
   ['        drawObservation?.success(drawnSnapshot,reusedPixels);','        drawObservation?.success(drawnSnapshot,reusedPixels);\n        presentationTransition?.presented(drawnSnapshot);'],
   ['        drawObservation?.failed();\n        canvasFrame.current = undefined;','        drawObservation?.failed();\n        presentationTransition?.activity("draw-failed");\n        canvasFrame.current = undefined;'],
   ['    const uninstall = scheduler.install({\n      draw,','    const uninstall = scheduler.install({\n      isSuspended: () => presentationTransition?.isHolding() ?? false,\n      draw,'],
   ['      failed: error => { preparationFailure.current = { error }; },','      failed: error => { preparationFailure.current = { error }; presentationTransition?.activity("prepare-failed"); },'],
   ['    const scheduleDraw = scheduler.requestPreparation;','    const offTransition = presentationTransition?.subscribe(() => {\n      if(presentationTransition.isHolding())scheduler.suspend();else scheduler.requestPreparation();\n    });\n    const scheduleDraw = scheduler.requestPreparation;'],
   ['      unsubscribeFrames();','      unsubscribeFrames();\n      offTransition?.();'],
   ['    canvasFrameVersion,\n    frameSource,','    canvasFrameVersion,\n    presentationTransition,\n    frameSource,'],
  ],
  'Workbench.tsx':[
   ['  const runtimeLifecycle = useWorkbenchRuntimeLifecycle(runtimeStore);',`  useEffect(() => {
    const activity=()=>runtimeStore.presentationTransition.activity("user-input");
    const hidden=()=>{if(document.visibilityState!=="visible")runtimeStore.presentationTransition.activity("window-hidden");};
    const blur=()=>runtimeStore.presentationTransition.activity("window-blur");
    const events=["keydown","keyup","pointerdown","pointerup","pointermove","wheel"] as const;
    for(const event of events)window.addEventListener(event,activity,{capture:true,passive:true});
    document.addEventListener("visibilitychange",hidden);window.addEventListener("blur",blur);
    return()=>{for(const event of events)window.removeEventListener(event,activity,true);
      document.removeEventListener("visibilitychange",hidden);window.removeEventListener("blur",blur);
      runtimeStore.presentationTransition.activity("workbench-detached");};
  },[runtimeStore]);
  const runtimeLifecycle = useWorkbenchRuntimeLifecycle(runtimeStore);`],
   ['              snapshot={runtimeProjection}','              snapshot={runtimeProjection}\n              presentationTransition={runtimeStore.presentationTransition}'],
   ['                const raw =\n                  input.action','                runtimeStore.presentationTransition.activity("game-input");\n                const raw =\n                  input.action'],
  ],
 };
}
