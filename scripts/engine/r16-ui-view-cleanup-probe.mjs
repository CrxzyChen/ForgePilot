import { NativeUiViewV2 } from '../../studio/electron/renderer/native-ui-view-v2.ts';
import { NativeUiViewport } from '../../studio/electron/renderer/native-ui-viewport.ts';
import { NativeUiSurfaceV2 } from '../../studio/electron/renderer/native-ui-surface-v2.ts';
import { NativeUiPresentationResourcesV2 } from '../../studio/electron/renderer/native-ui-resources-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';

const assert = (ok, message) => { if (!ok) throw Error(message); };
const messages = error => error instanceof AggregateError ? error.errors.flatMap(messages) : [error?.message ?? String(error)];
window.runCleanup = async (kind, fixture) => {
  const observations = { kind, events: [], failures: [] };
  const faults = [];
  const fault = stage => { const error=Error('CONTROLLED_'+stage);faults.push(error);return error; };
  const root = document.querySelector('#view');
  const publication = fixture.publication;
  const summary = { version: 'native-ui-view/2', token: publication.token,
    source: { source: 'ui/main.json', sha256: publication.documentSha256, bytes: 1 },
    nodes: publication.updates.map(({id,kind,text_style,image}) => ({id,kind,text_style,image})),
    font: NATIVE_UI_FONT_V2, images: [fixture.image], observeWork: false };
  let callback, closeCalls = 0, routes = 0, resets = 0, reentrant, view;
  const expected = [];
  const has = stage => kind === stage + '-failure' || (kind === 'combined-failures' && ['unsubscribe','input-reset','native-close'].includes(stage));
  for (const stage of ['unsubscribe','viewport','input-reset','surface','resource','native-close']) if (has(stage)) expected.push('CONTROLLED_'+stage);
  for (const [stage, prototype] of [['viewport',NativeUiViewport.prototype],['surface',NativeUiSurfaceV2.prototype],['resource',NativeUiPresentationResourcesV2.prototype]]) {
    const original = prototype.dispose;
    prototype.dispose = function () { observations.events.push(stage); const result = original.call(this); if (has(stage)) throw fault(stage); return result; };
  }
  const api = {
    async nativeUiResource(_project,token,id) {
      const font = id === summary.font.id;
      const response = await fetch(font ? './font.ttf' : './image.png');
      return {ok:true,value:{token,kind:font?'font':'image',mime:font?'font/ttf':'image/png',metadata:font?summary.font:fixture.image,bytes:new Uint8Array(await response.arrayBuffer())}};
    },
    async nativeUiFontVerification() { throw Error('Unexpected warm font path in fresh renderer'); },
    async subscribeNativeUi(_project,_token,listener) { callback=listener; return () => {
      observations.events.push('unsubscribe'); reentrant=view.dispose(); if (has('unsubscribe')) throw fault('unsubscribe');
    }; },
    async nativeUi(_project,name) {
      if (name==='runtime.ui.snapshot') { callback(publication); return {ok:true,value:{}}; }
      if (name==='runtime.ui.close') { observations.events.push('native-close'); closeCalls++; if (has('native-close')) throw fault('native-close'); return {ok:true,value:{}}; }
      if (name==='runtime.ui.input') { routes++;return {ok:true,value:{routed:{consumed:true,activated:null}}}; }
      routes++; throw Error('Unexpected route '+name);
    },
  };
  try {
    view = new NativeUiViewV2(root,'controlled-renderer-fixture',summary,{deliver(){routes++;},resetGameInput(){resets++;observations.events.push('input-reset');if(has('input-reset'))throw fault('input-reset');},failed(error){observations.failures.push(messages(error));}},api);
    await view.start();
    const liveKey=new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true});
    root.dispatchEvent(liveKey);
    await new Promise(resolve=>setTimeout(resolve,0));
    observations.liveInput={intercepted:liveKey.defaultPrevented,work:view.work.input};
    assert(liveKey.defaultPrevented && view.work.input.accepted===1 && view.work.input.completed===1,'Live input positive control failed');
    view.observeViewport();
    // Take pixels synchronously before ResizeObserver may request a native resize.
    const canvases = [...root.querySelectorAll('canvas')];
    observations.before = view.work;
    observations.ink = canvases.reduce((n,c)=>n+[...c.getContext('2d').getImageData(0,0,c.width,c.height).data].filter((v,i)=>i%4===3&&v>0).length,0);
    assert(view.work.surface.nodes===24 && view.work.surface.glyphs.entries>0 && view.work.surface.glyphs.leases>0,'Missing live paints/glyphs');
    assert(view.work.resources.images===1 && view.work.resources.decodedBytes===1024 && view.work.resources.fontRegistered && observations.ink>100,'Missing actual loaded resources');
    let closing;
    try { closing = view.dispose(); observations.synchronousThrow=false; }
    catch(error) { observations.synchronousThrow=true; observations.syncErrors=messages(error); }
    const repeated = view.dispose();
    observations.samePromise = closing===repeated && reentrant===repeated;
    observations.closeErrors = await repeated.then(()=>{observations.failureObjectsPreserved=faults.length===0;return [];},error=>{
      const actual=error instanceof AggregateError?error.errors:[error];
      observations.failureObjectsPreserved=actual.length===faults.length && faults.every(e=>actual.includes(e));
      return messages(error);
    });
    observations.after = view.work;
    observations.closeCalls = closeCalls; observations.resets=resets;
    observations.canvasPixels = canvases.map(c=>c.width*c.height);
    observations.remainingNodes=root.children.length;
    observations.registeredFonts=[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length;
    try { callback(publication); observations.latePublication='ACCEPTED'; } catch(error) { observations.latePublication=error.message; }
    const priorRoutes=routes;
    const retiredKey=new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true});
    const retiredPointer=new PointerEvent('pointerup',{isPrimary:true,button:0,bubbles:true,cancelable:true});
    root.dispatchEvent(retiredKey);
    root.dispatchEvent(retiredPointer);
    await Promise.resolve(); observations.retiredInputRoutes=routes-priorRoutes;
    observations.retiredInputIntercepted=retiredKey.defaultPrevented||retiredPointer.defaultPrevented;
    observations.inputWorkAfterRetiredEvents=view.work.input;
    const w=observations.after;
    const checks = [
      [!observations.synchronousThrow && observations.samePromise,'single asynchronous closing promise'],
      [closeCalls===1 && resets===1,'native close and input cleanup exactly once'],
      [JSON.stringify([...observations.closeErrors].sort((a,b)=>a<b?-1:a>b?1:0))===JSON.stringify([...expected].sort((a,b)=>a<b?-1:a>b?1:0)),'preserve every failure'],
      [w.closed && w.sequence===null && w.input.pending===0 && w.viewport.closed,'retire input viewport receiver'],
      [w.surface.nodes===0 && w.surface.spareNodes===0 && w.surface.glyphs.entries===0 && w.surface.glyphs.bytes===0 && w.surface.glyphs.leases===0 && w.surface.glyphs.measurementPixels===0,'retire surface and glyphs'],
      [w.resources.closed && !w.resources.fontRegistered && w.resources.images===0 && w.resources.decodedBytes===0 && w.resources.sharedFont.registeredOwners===0,'retire images and font lease'],
      [observations.canvasPixels.every(p=>p===0) && observations.remainingNodes===0 && observations.registeredFonts===0,'retire real DOM canvas and font registration'],
      [observations.latePublication==='NATIVE_UI_VIEW_CLOSED' && observations.retiredInputRoutes===0 && !observations.retiredInputIntercepted && JSON.stringify(observations.inputWorkAfterRetiredEvents)===JSON.stringify(w.input),'reject late callback and input'],
      [['unsubscribe','viewport','input-reset','surface','resource','native-close'].every(stage=>observations.events.filter(s=>s===stage).length===1),'attempt every independent stage once'],
      [observations.failureObjectsPreserved,'preserve original failure objects'],
    ];
    observations.checks=checks.map(([ok,id])=>({id,status:ok?'PASS':'FAIL'}));
    observations.status=checks.every(([ok])=>ok)?'PASS':'FAIL';
  } catch(error) { observations.status='FAIL';observations.error=error.stack; }
  return observations;
};
