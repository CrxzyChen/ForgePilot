import assert from 'node:assert/strict';
export function instrumentCandidateGap(file,source){
 let code=source;const edits=[];const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
 if(file==='EngineViewport.tsx'){
  replace('    const uninstall = scheduler.install({','    (globalThis as any).__n08Gap?.register(webGlCanvas,scheduler.token);\n    const uninstall = scheduler.install({');
  replace("      canPrepare: () => has3d && webGlCanvas.dataset.renderTick!==undefined && !preparationFailure.current,", "      canPrepare: () => {const ready=has3d && webGlCanvas.dataset.renderTick!==undefined && !preparationFailure.current;if(!ready)(globalThis as any).__n08Gap?.reason(scheduler.token,23);return ready;},");
  replace("        if (preparationFailure.current) return 'idle';", "        if (preparationFailure.current) {(globalThis as any).__n08Gap?.reason(scheduler.token,20);return 'idle';}");
  for(const [condition,kind]of [["contentSource.getSnapshot().snapshot !== contentSnapshot || nativeImages.error || objLoader.current?.error",21],["!frame.payload.controller || frame.payload.drawables.some(item => item.visible && item.resourceIssue)",22]])replace(`        if (${condition}) return 'idle';`,`        if (${condition}) {(globalThis as any).__n08Gap?.reason(scheduler.token,${kind});return 'idle';}`);
 }else if(file==='webgl3d-renderer.ts'){
  replace("    if(previous.fence.poll(previous.fence.identity).status==='pending')return false;", "    const __n08Poll=(globalThis as any).__n08Gap?.pollStart(input.canvas,previous.fence,previous.input.snapshot.tick)??0;\n    const __n08Pending=previous.fence.poll(previous.fence.identity).status==='pending';\n    (globalThis as any).__n08Gap?.pollEnd(__n08Poll,__n08Pending);\n    if(__n08Pending)return false;");
  replace("      drawCompletions.delete(input.canvas);previous.fence.cancel();return true;", "      (globalThis as any).__n08Gap?.canceled(input.canvas,previous.fence,previous.input.snapshot.tick);\n      drawCompletions.delete(input.canvas);previous.fence.cancel();return true;");
  replace("  const completion=drawCompletions.get(canvas);drawCompletions.delete(canvas);completion?.fence.cancel();", "  const completion=drawCompletions.get(canvas);if(completion)(globalThis as any).__n08Gap?.canceled(canvas,completion.fence,completion.input.snapshot.tick);drawCompletions.delete(canvas);completion?.fence.cancel();");
  replace("        fence:new ControllerGpuCandidate(drawnGl,identity,{validateAndPublish(){},cancel(){}},undefined,'pending')});", "        fence:new ControllerGpuCandidate(drawnGl,identity,{validateAndPublish(){},cancel(){}},undefined,'pending')});\n      (globalThis as any).__n08Gap?.submitted(input.canvas,drawCompletions.get(input.canvas)!.fence,pending.input.snapshot.tick);");
  replace("  if(!owner||!input.snapshot.payload.controller)return'idle';", "  if(!owner||!input.snapshot.payload.controller){(globalThis as any).__n08Gap?.canvasReason(input.canvas,40);return'idle';}");
  replace("      input.canvas.height!==Math.max(1,Math.round(input.height*input.pixelRatio)))return'idle';", "      input.canvas.height!==Math.max(1,Math.round(input.height*input.pixelRatio))){(globalThis as any).__n08Gap?.canvasReason(input.canvas,41);return'idle';}");
  replace("      previous.input.snapshot.payload===input.snapshot.payload&&previous.input.snapshot.tick===input.snapshot.tick)return'idle';", "      previous.input.snapshot.payload===input.snapshot.payload&&previous.input.snapshot.tick===input.snapshot.tick){(globalThis as any).__n08Gap?.canvasReason(input.canvas,42);return'idle';}");
  replace("  if(previous.scope!==scope||!samePresentationSources(previous.input,input))return'idle';", "  if(previous.scope!==scope||!samePresentationSources(previous.input,input)){(globalThis as any).__n08Gap?.canvasReason(input.canvas,43);return'idle';}");
 }else if(file==='viewport-presentation-scheduler.ts'){
  code=code.replaceAll('\r\n','\n');
  replace('type Callbacks = {','type Callbacks = {\n  __n08Owner?:object;');
  replace('    draw: () => current?.draw(),','    __n08Owner: token,\n    draw: () => current?.draw(),');
  replace('  let frame: number | undefined, task: number | undefined, attempts = 0, disposed = false;', '  let frame: number | undefined, task: number | undefined, attempts = 0, disposed = false;\n  let __n08Frame=0,__n08Task=0;');
  replace('    if (task !== undefined) clock.cancelTask(task);','    if (task !== undefined) {(globalThis as any).__n08Gap?.callback(8,__n08Task);clock.cancelTask(task);}');
  replace('    if (disposed || task !== undefined || attempts >= 2 || !callbacks.canPrepare()) return;', '    if(disposed||task!==undefined)return;\n    if(attempts>=2){(globalThis as any).__n08Gap?.reason(callbacks.__n08Owner,24);return;}\n    if(!callbacks.canPrepare())return;');
  replace('    task = clock.task(() => {\n      task = undefined;', '    const __n08Id=(globalThis as any).__n08Gap?.queued(callbacks.__n08Owner,5,attempts===0?0:4)??0;__n08Task=__n08Id;\n    task = clock.task(() => {\n      (globalThis as any).__n08Gap?.callback(6,__n08Id);try{\n      task = undefined;');
  replace('      catch (error) { callbacks.failed(error); }\n    }, attempts === 0 ? 0 : 4);', '      catch (error) { callbacks.failed(error); }\n      }finally{(globalThis as any).__n08Gap?.callback(7,__n08Id); }\n    }, attempts === 0 ? 0 : 4);');
  replace('    frame = clock.frame(() => {\n      frame = undefined;', '    const __n08Id=(globalThis as any).__n08Gap?.queued(callbacks.__n08Owner,1,0)??0;__n08Frame=__n08Id;\n    frame = clock.frame(() => {\n      (globalThis as any).__n08Gap?.callback(2,__n08Id);try{\n      frame = undefined;');
  replace('      if (callbacks.needsFrame()) { request(); prepare(); }\n    });', '      if (callbacks.needsFrame()) { request(); prepare(); }\n      }finally{(globalThis as any).__n08Gap?.callback(3,__n08Id); }\n    });');
  replace('      if (frame !== undefined) clock.cancelFrame(frame);', '      if (frame !== undefined) {(globalThis as any).__n08Gap?.callback(4,__n08Frame);clock.cancelFrame(frame);}');
 }else throw Error(file);
 return{code,edits};
}
