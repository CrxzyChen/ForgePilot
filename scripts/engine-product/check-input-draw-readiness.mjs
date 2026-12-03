import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {waitForInputDraw} from './input-draw-readiness-observer.mjs';
import {runEngineGate} from '../engine/evidence.ts';
function fixture(tick=20,pending='true',status='running') {
  const canvas={isConnected:true,dataset:{renderTick:String(tick),renderPending:pending}};
  let callback,timer,observed=0,disconnected=0,cleared=0,now=0;
  const globals={__n08RuntimeStatus:status,document:{querySelector:()=>canvas},performance:{now:()=>++now},
    MutationObserver:class {constructor(fn){callback=fn;}observe(target,options){assert.equal(target,canvas);assert.deepEqual(Array.from(options.attributeFilter),['data-render-tick','data-render-pending']);observed++;}disconnect(){disconnected++;}},
    setTimeout(fn,ms){assert.equal(ms,2000);timer=fn;return 1;},clearTimeout(id){assert.equal(id,1);cleared++;}};
  const wait=runInNewContext('('+waitForInputDraw.toString()+')',globals);
  return {canvas,globals,wait,notify:()=>callback(),timeout:()=>timer(),counts:()=>({observed,disconnected,cleared})};
}
await runEngineGate('N08','engine-product-development/1','input-draw-readiness','BOUNDED_DIAGNOSTIC_OBSERVER_NO_PIXEL_PROXY',[
  {id:'immediate-complete-newer-draw',async run(){const f=fixture(21,'false');const r=await f.wait(20,2000);assert.equal(r.renderTick,21);assert.equal(r.notifications,0);assert.deepEqual(f.counts(),{observed:0,disconnected:1,cleared:0});return r;}},
  {id:'reject-old-or-pending-until-whole-new-draw',async run(){const f=fixture();let resolved=false;const p=f.wait(20,2000).then(r=>{resolved=true;return r;});f.canvas.dataset.renderPending='false';f.notify();await Promise.resolve();assert.equal(resolved,false);f.canvas.dataset.renderTick='21';f.canvas.dataset.renderPending='true';f.notify();await Promise.resolve();assert.equal(resolved,false);f.canvas.dataset.renderPending='false';f.notify();const r=await p;f.notify();assert.equal(r.notifications,3);assert.deepEqual(f.counts(),{observed:1,disconnected:1,cleared:1});return r;}},
  {id:'timeout-stopped-and-removed-retire-observer',async run(){for(const mode of ['timeout','stop','remove']){const f=fixture(),p=f.wait(20,2000);const check=assert.rejects(p,new RegExp(mode==='timeout'?'WAIT_TIMEOUT':mode==='stop'?'RUNTIME_STOPPED':'CANVAS_REMOVED'));if(mode==='timeout')f.timeout();else{if(mode==='stop')f.globals.__n08RuntimeStatus='paused';else f.canvas.isConnected=false;f.notify();}await check;assert.deepEqual(f.counts(),{observed:1,disconnected:1,cleared:1});}return {failureModes:3};}},
  {id:'invalid-bounds-and-missing-canvas',async run(){const f=fixture();for(const [tick,ms] of [[-1,2000],[.5,2000],[20,0],[20,2001],[20,NaN]])assert.throws(()=>f.wait(tick,ms),/INPUT_DRAW_WAIT_ARGUMENT/);f.globals.document.querySelector=()=>null;await assert.rejects(f.wait(20,2000),/INPUT_DRAW_CANVAS_MISSING/);assert.deepEqual(f.counts(),{observed:0,disconnected:0,cleared:0});return {invalidArguments:5};}},
],[import.meta.filename,'scripts/engine-product/input-draw-readiness-observer.mjs','docs/development/contracts/N08-INPUT-DRAW-AWARE-CAPTURE.json']);
