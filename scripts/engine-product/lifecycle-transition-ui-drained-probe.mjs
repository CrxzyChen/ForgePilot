/** Real Electron/React handlers; synthetic DOM events are not physical input timing. */
import assert from 'node:assert/strict';

export async function runLifecycleProbe({evaluate,command,wait,cdp,snapshot,delay,record}) {
 const cases=[];
 const report=()=>evaluate('window.__n08Transition.report()');
 const button=async title=>assert(await evaluate('(()=>{const b=document.querySelector('+JSON.stringify('.titlebar-run button[title="'+title+'"]')+');if(!b||b.disabled)return false;b.click();return true;})()'));
 const paused=async()=>{
  await button('暂停');await wait('window.__n08RuntimeStatus==="paused"');
  const drained=await command('runtime.pause');assert.equal(drained.status,'paused');
  await wait('window.__n08Tick>='+drained.tick);
  const a=await report();assert.equal(a.phase,'IDLE');assert(!a.pending);
  const tick=await evaluate('window.__n08Tick');await delay(80);assert.equal(await evaluate('window.__n08Tick'),tick);
  return a;
 };
 const onHold=async action=>{
  await evaluate('(()=>{if(window.__n08LifecycleOff)throw Error("LIVE_TEST_LISTENER");window.__n08LifecycleEvent=null;const g=window.__n08Transition;window.__n08LifecycleOff=g.subscribe(()=>{if(!g.isHolding())return;window.__n08LifecycleOff();window.__n08LifecycleOff=undefined;const before=g.report();'+action+';window.__n08LifecycleEvent={before,after:g.report()};});})()');
 };
 const resume=()=>button('继续游戏');
 const event=async()=>{await wait('!!window.__n08LifecycleEvent');return evaluate('window.__n08LifecycleEvent');};
 try {
  await command('runtime.start',{ticks:1,continuous:false,seed:1801,recordInputs:false});
  await wait('document.querySelector("[data-game-ui]")?.dataset.gameUi==="ready"');
  await wait('(()=>{const c=document.querySelector(".game-runtime-editor .engine-viewport-webgl");return c?.dataset.renderTick==="1"&&c.dataset.renderPending!=="true"})()');
  const attributes=await evaluate('document.querySelector(".game-runtime-editor .engine-viewport-webgl").getContext("webgl2").getContextAttributes()');
  assert(attributes.preserveDrawingBuffer);assert.equal(attributes.desynchronized,false);
  await paused();await resume();
  await wait('window.__n08Transition.report().releases>=1&&!window.__n08Transition.report().pending');
  const first=await report();assert.equal(first.holds,1);assert.equal(first.releases,1);
  snapshot();cases.push({id:'ordinary-toolbar-resume-first-frame-releases',report:first,attributes});

  await paused();
  await onHold('const c=document.querySelector(".game-runtime-editor .native-game-ui");c.focus();c.dispatchEvent(new KeyboardEvent("keydown",{key:"d",code:"KeyD",bubbles:true}));');
  await resume();const input=await event();
  assert.equal(input.before.phase,'HOLDING');assert.equal(input.after.phase,'SETTLED');
  assert.equal(input.after.lastReason,'user-input');assert.equal(input.after.cancellations,input.before.cancellations+1);
  await wait('window.__n08InputCommit?.sequence>=1');
  // Key-up traverses Chromium and the ordinary focused React viewport handler.
  await cdp.call('Input.dispatchKeyEvent',{type:'keyUp',key:'d',code:'KeyD',windowsVirtualKeyCode:68});
  await wait('window.__n08InputCommit?.sequence>=2');
  const audit=(await command('runtime.read_state')).nativeInput;
  assert(audit.applied>=2);assert.equal(audit.rejected,0);
  cases.push({id:'first-key-cancels-hold-before-real-input-bridge',event:input,audit});

  await paused();
  await onHold('window.dispatchEvent(new Event("blur"));');
  await resume();const blur=await event();
  assert.equal(blur.after.lastReason,'window-blur');assert(!blur.after.pending);
  cases.push({id:'blur-during-hold-cancels-owned-work',event:blur});

  await paused();
  await onHold('document.querySelector(".game-runtime-editor > .engine-viewport").style.visibility="hidden";');
  await resume();await event();await wait('!window.__n08Transition.report().pending');
  const hidden=await report(),hiddenTick=await evaluate('window.__n08Tick');
  await delay(100);assert(await evaluate('window.__n08Tick')>hiddenTick);
  await evaluate('document.querySelector(".game-runtime-editor > .engine-viewport").style.visibility=""');
  await wait('Number(document.querySelector(".game-runtime-editor .engine-viewport-webgl")?.dataset.renderTick)>'+hiddenTick);
  assert.equal((await report()).arms,hidden.arms);
  cases.push({id:'hidden-viewport-keeps-native-ticks-and-restores-without-rearming',report:hidden});

  await paused();
  const oldReport=await report(),oldOwner=oldReport.owner;
  await button('从初始 Scene 重新启动运行会话');
  await wait('window.__n08Transition.report().owner.sessionId!=='+JSON.stringify(oldOwner.sessionId));
  await wait('window.__n08Transition.report().phase==="SETTLED"&&!window.__n08Transition.report().pending');
  const replacement=await report();assert(replacement.owner.generation>oldOwner.generation);
  assert(replacement.holds>oldReport.holds,'RESTART_FIRST_PICTURE_TRANSITION_WAS_CANCELLED');
  await wait('document.querySelector("[data-game-ui]")?.dataset.gameUi==="ready"');
  await wait('(()=>{const c=document.querySelector(".game-runtime-editor .engine-viewport-webgl");return !!c?.dataset.renderTick&&c.dataset.renderPending!=="true"})()');
  snapshot();cases.push({id:'restart-replaces-owner-and-retires-old-transition',before:oldOwner,after:replacement});

  await paused();
  await onHold('const c=document.querySelector(".game-runtime-editor .engine-viewport-webgl");window.__n08LostTick=Number(c.dataset.renderTick);window.__n08LostContext=c.getContext("webgl2").getExtension("WEBGL_lose_context");if(!window.__n08LostContext)throw Error("NO_CONTEXT_LOSS_EXTENSION");window.__n08LostContext.loseContext();');
  await resume();await event();
  await wait('document.querySelector(".game-runtime-editor .engine-viewport-webgl").getContext("webgl2").isContextLost()');
  await wait('!window.__n08Transition.report().pending');
  const lost=await report();
  await evaluate('window.__n08LostContext.restoreContext();true');
  await wait('!document.querySelector(".game-runtime-editor .engine-viewport-webgl").getContext("webgl2").isContextLost()');
  await wait('(()=>{const c=document.querySelector(".game-runtime-editor .engine-viewport-webgl");return Number(c.dataset.renderTick)>window.__n08LostTick&&c.dataset.renderPending!=="true"})()');
  assert.equal((await report()).arms,lost.arms);
  cases.push({id:'context-loss-cancels-and-resource-restore-does-not-rearm',report:lost});

  await paused();
  await onHold('document.querySelector(".titlebar-run button[title=\\"停止\\"]").click();');
  await resume();await event();await wait('window.__n08RuntimeStatus==="stopped"');
  const stopped=await report();assert.equal(stopped.phase,'IDLE');assert(!stopped.pending);
  await delay(100);assert.deepEqual(await report(),stopped);
  assert.equal(await evaluate('typeof window.__n08LifecycleOff'),'undefined');
  cases.push({id:'stop-during-transition-no-stale-callback-resurrection',report:stopped});
  return {cases,attributes,scope:'Actual isolated Electron normal Workbench, native runtime and React handlers; synthetic DOM timing controls, not physical input or OS visibility qualification.'};
 } finally {
  record(cases);
  await evaluate('(()=>{window.__n08LifecycleOff?.();window.__n08LifecycleOff=undefined;const v=document.querySelector(".game-runtime-editor > .engine-viewport");if(v)v.style.visibility="";})()').catch(()=>{});
 }
}
