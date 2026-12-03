import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync, cpSync} from 'node:fs';
import {resolve, join, dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {runEngineGate, hashFile} from '../engine/evidence.ts';

const baseline=false,restored=true;
const contract = resolve('docs/development/contracts/N08-PRIVATE-CYCLE-PATH.json');
const spec = JSON.parse(readFileSync(contract, 'utf8'));
const out = mkdtempSync(resolve('artifacts/engine-product/N08/private-collection-owner-check-'));
const files = [], inputs = new Set([import.meta.filename, contract]), modules = [];
for (const row of spec.sources) { assert.equal(hashFile(row.snapshot), row.sha256); inputs.add(row.path); inputs.add(row.snapshot); }
for (const original of [true, baseline]) {
  const entry = spec.sources[0], output = join(out, modules.length===0 ? 'original.mjs' : 'candidate.mjs');
  const result = await build({
    stdin: {contents: readFileSync(original ? entry.snapshot : entry.path, 'utf8') + '\nexport {packRuntimeControllerPublication} from "./native-runtime-controller-transport.ts";', loader: 'ts', resolveDir: dirname(entry.path)},
    bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: output, metafile: true, logLevel: 'silent',
    plugins: original ? [{name: 'frozen-original-bridge', setup(b) {
      b.onLoad({filter: /native-render-bridge\.ts$/}, args => {
        const row = spec.sources.find(r => resolve(r.path) === resolve(args.path)); if(!row)return undefined;
        return {contents: readFileSync(row.snapshot, 'utf8'), loader: 'ts', resolveDir: dirname(row.path)};
      });
    }}] : [],
  });
  for (const p of Object.keys(result.metafile.inputs)) if (p !== '<stdin>') inputs.add(p);
  files.push(output); modules.push(await import(pathToFileURL(output).href));
}
const preparedPath = resolve('artifacts/engine-product/N08/input-capture-page-prepared-dDLsW1/prepared.json');
const prepared = JSON.parse(readFileSync(preparedPath, 'utf8'));
for (const [p,h] of Object.entries(prepared.projectHashes)) { assert.equal(hashFile(p), h); inputs.add(p); }
inputs.add(preparedPath);
const project = join(out, 'project'); cpSync(prepared.project, project, {recursive:true});
const binary = resolve('target/debug/game-runtime.exe'); inputs.add(binary);
function counted(run) {
  const values = Object.values, freeze = Object.freeze, seen = new WeakSet();
  let walks = 0, repeatedWalks = 0, freezes = 0, arraySlots = 0;
  Object.values = value => { walks++;if(Array.isArray(value))arraySlots+=value.length; if (seen.has(value)) repeatedWalks++; seen.add(value); return values(value); };
  Object.freeze = value => { freezes++; return freeze(value); };
  try { return {result: run(), counts: {walks, repeatedWalks, freezes, arraySlots}}; }
  finally { Object.values = values; Object.freeze = freeze; }
}
let captured; const wires=[];
function receive(api, wire, state, own = api.createRuntimeRenderPayloadOwner('message-port-transfer/1')) {
  const next = api.applyRuntimePublication(state, wire, 'message-port-transfer/1');
  next.renderSnapshot.payload = own(next.renderSnapshot.payload); return next;
}
function fresh(api) {
  return receive(api, structuredClone(api.packRuntimeControllerPublication(new api.RuntimePublicationEncoder('immutable-transport').encode(captured))));
}
function delta(state, change = {}) {
  const {payload, ...snapshot} = state.renderSnapshot;
  return {version:'runtime-publication/3', runtime:{...state, renderSnapshot:undefined, sequence:state.sequence + 1},
    render:{kind:'delta', baseSequence:state.sequence, snapshot:{...snapshot, sequence:state.sequence + 1},
      patch:{activeSceneId:payload.activeSceneId, cameras:{changed:[]}, drawables:{changed:[]}, lights:{changed:[]}, resources:{changed:[]}, controller:payload.controller, ...change}}};
}
await runEngineGate('N08', 'engine-product-development/1', baseline?'private-collection-owner-baseline':restored?'private-cycle-path-delta':'private-collection-owner', 'ACTUAL_WORKER_PRIVATE_COLLECTION_OWNERSHIP_NOT_INPUT_QUALIFICATION', [
  {id:'136actual-worker-ticks-full-parity-and-total-traversal-count', async run() {
    const host = await NativeSessionHost.open(project, binary, {render:true, seed:1801, componentObservation:'presentation-audio2-components/1'});
    const actors = modules.map(api => ({api, encoder:new api.RuntimePublicationEncoder('immutable-transport'), own:api.createRuntimeRenderPayloadOwner('message-port-transfer/1'), state:undefined, walks:0, repeatedWalks:0, freezes:0, arraySlots:0}));
    try {
      for (let tick=0; tick<=136; tick++) {
        if (tick) assert.equal((await host.advanceSummary([[]])).failure, null);
        const id = host.identity; assert.equal(id.tick, tick);
        const expected = {status:'running', sessionId:id.session, executionRevision:id.revision, generation:1, sequence:tick, tick, seed:1801, durationMs:null, stateHash:null, renderSnapshot:host.renderSnapshot(1,tick), nativeAudioSnapshot:host.audioSnapshot()};
        for (const a of actors) {
          const wire = structuredClone(a.api.packRuntimeControllerPublication(a.encoder.encode(expected)));
          if(a===actors[0])wires.push(structuredClone(wire));
          const measured = counted(() => receive(a.api, wire, a.state, a.own)); a.state = measured.result;
          for (const key of ['walks','repeatedWalks','freezes','arraySlots']) a[key] += measured.counts[key];
          assert(a.api.isPrivateRuntimeRenderData(a.state.renderSnapshot.payload));
          assert(Object.isFrozen(a.state.renderSnapshot.payload.drawables));
          assert.deepEqual(counted(() => a.own(a.state.renderSnapshot.payload)).counts, {walks:0,repeatedWalks:0,freezes:0,arraySlots:0});
          assert.deepEqual(a.state.renderSnapshot.payload, expected.renderSnapshot.payload);
        }
        assert.deepEqual(actors[0].state, actors[1].state);
        if (tick === 136) captured = expected;
      }
    } finally { await host.close(); }
    const counts = actors.map(({walks,repeatedWalks,freezes,arraySlots})=>({walks,repeatedWalks,freezes,arraySlots}));
    if(baseline||restored)assert.deepEqual(counts[0],counts[1]);else{assert(counts[0].walks>counts[1].walks);assert(counts[0].arraySlots>counts[1].arraySlots);assert.equal(counts[0].repeatedWalks,counts[1].repeatedWalks);}
    assert.equal(host.identity, undefined);
    const result = {ticks:136, snapshots:137, original:counts[0], candidate:counts[1], completeValuesEqual:true, hostClosed:true};
    const path = join(out, 'work.json'); writeFileSync(path, JSON.stringify(result,null,2)); files.push(path); return result;
  }},
  {id:'alternating-uninstrumented-complete-receiver-timing',run(){
    const rounds=[];
    for(let round=0;round<12;round++){
      const times=[0,0];
      for(const index of (round%2?[1,0]:[0,1])){
        const api=modules[index],own=api.createRuntimeRenderPayloadOwner('message-port-transfer/1');let state;
        for(const saved of wires){
          const wire=structuredClone(saved),start=performance.now();
          state=receive(api,wire,state,own);times[index]+=performance.now()-start;
        }
        assert.equal(state.tick,136);
      }
      rounds.push({round,originalMs:times[0],candidateMs:times[1]});
    }
    const p=join(out,'receiver-timing.json');writeFileSync(p,JSON.stringify({warmupRounds:2,rounds,scope:'actual137wire stream: initial replacement plus ordered deltas; complete apply+own; cloning excluded; not ordinary input qualification'},null,2));files.push(p);
    return{rounds:rounds.length,timing:p};
  }},
  {id:'deep-cycle-freeze-failure-and-reentrant-guard-recovery',run(){
    const outcomes=[];
    for(const api of modules){
      const own=api.createRuntimeRenderPayloadOwner('message-port-transfer/1');
      const root={};let leaf=root;for(let i=0;i<256;i++){leaf.next={};leaf=leaf.next;}leaf.back=root;
      assert.throws(()=>own(root),/RUNTIME_RENDER_TRANSPORT_CYCLE/);
      delete leaf.back;assert.equal(own(root),root);assert(Object.isFrozen(leaf));
      const reentrant={};Object.defineProperty(reentrant,'value',{enumerable:true,configurable:true,get(){return own(reentrant);}});
      assert.throws(()=>own(reentrant),/RUNTIME_RENDER_TRANSPORT_CYCLE/);
      Object.defineProperty(reentrant,'value',{value:{n:1},enumerable:true});assert.equal(own(reentrant),reentrant);
      let reject=true;const child={ok:1},target={child};
      const proxy=new Proxy(target,{preventExtensions(t){if(reject)throw Error('controlled-freeze-failure');return Reflect.preventExtensions(t);}});
      assert.throws(()=>own(proxy),/controlled-freeze-failure/);assert(!api.isPrivateRuntimeRenderData(proxy));assert(api.isPrivateRuntimeRenderData(child));
      reject=false;assert.equal(own(proxy),proxy);assert(api.isPrivateRuntimeRenderData(proxy));
      outcomes.push({deepCycleRejected:256,reentrantRejected:true,failedRootNotProven:true,childProofSurvives:true,recovery:true});
    }
    assert.deepEqual(outcomes[0],outcomes[1]);return{outcomes};
  }},
  {id:'private-reuse-generic-detachment-and-complete-child-freeze', run() {
    const api = modules[1], own = api.createRuntimeRenderPayloadOwner('message-port-transfer/1');
    const shared = {n:-0}, list = []; list.length=4; list[2]=shared; list.extra={n:2};
    const value={list,shared}; assert.equal(own(value),value); assert(!Object.hasOwn(list,0));
    assert(Object.isFrozen(list.extra)&&Object.isFrozen(shared)&&Object.isFrozen(list));
    assert.deepEqual(counted(()=>api.createRuntimeRenderPayloadOwner('message-port-transfer/1')(value)).counts,{walks:0,repeatedWalks:0,freezes:0,arraySlots:0});
    const caller={list:[{n:1}]}, copy=api.createRuntimeRenderPayloadOwner()(caller);
    assert.notEqual(copy,caller); assert.notEqual(copy.list[0],caller.list[0]); assert(!Object.isFrozen(caller.list[0]));
    caller.list[0].n=3; assert.equal(copy.list[0].n,1); assert(!api.isPrivateRuntimeRenderData(copy));
    return {sparseNamedShared:true,crossOwnerReuse:true,genericDetached:true};
  }},
  {id:'failed-deltas-preserve-baseline-and-cycle-guard-recovers', run() {
    const api=modules[1], state=fresh(api), before=structuredClone(state), entry=state.renderSnapshot.payload.drawables[0];
    let rejected=0;
    for (const edit of [
      p=>p.changed.push({...structuredClone(entry),id:'unknown-entry'}),
      p=>p.changed.push(structuredClone(entry),structuredClone(entry)),
      p=>p.order=['duplicate','duplicate'],
      p=>{const item=structuredClone(entry);item.extra=item;p.changed.push(item);},
      p=>{const item=structuredClone(entry);item.extra=new Map();p.changed.push(item);},
    ]) {
      const part={changed:[]}; edit(part);
      assert.throws(()=>receive(api,delta(state,{drawables:part}),state)); rejected++;
      assert.deepEqual(state,before);
    }
    const item=structuredClone(entry); item.extra={value:3};
    const valid=receive(api,delta(state,{drawables:{changed:[item]}}),state);
    assert(Object.isFrozen(item.extra)); assert(api.isPrivateRuntimeRenderData(item.extra));
    assert.equal(valid.renderSnapshot.payload.drawables[0].extra.value,3); assert.deepEqual(state,before);
    return {rejected,baselineUnchanged:true,guardRecovered:true};
  }},
  {id:'removal-reorder-replacement-and-eager-capture', run() {
    const states=modules.map(api=>{
      let state=fresh(api); const before=state.renderSnapshot.payload.drawables;
      const order=before.slice(1).map(v=>v.id).reverse();
      state=receive(api,delta(state,{drawables:{changed:[],order}}),state);
      assert.deepEqual(state.renderSnapshot.payload.drawables.map(v=>v.id),order);
      const replaced=fresh(api); assert.deepEqual(replaced.renderSnapshot.payload.drawables,before);
      return state;
    }); assert.deepEqual(states[0],states[1]);
    const reads=[], root={}, child={};
    Object.defineProperty(child,'inner',{enumerable:true,get(){reads.push('child');Object.freeze(root);return 7;}});
    Object.defineProperty(root,'first',{enumerable:true,get(){reads.push('first');return child;}});
    Object.defineProperty(root,'second',{enumerable:true,get(){reads.push('second');return 9;}});
    modules[1].createRuntimeRenderPayloadOwner('message-port-transfer/1')(root);
    assert.deepEqual(reads,['first','second','child']); assert(Object.isFrozen(child));
    return {completeOrderParity:true,replacementRestoresMembership:true,eagerReadOrder:reads};
  }},
  {id:'unproven-baseline-and-nonstandard-array-mapping-keep-complete-ownership',run(){
    const results=[];
    for(const api of modules){
      let rejected=0;
      for(const mode of ['base-map','order-map','constructor-species']){
        const state=structuredClone(fresh(api)),before=state.renderSnapshot.payload.drawables;
        let calls=0;
        if(mode==='base-map')Object.defineProperty(before,'map',{value:function(callback){calls++;const result=Array.prototype.map.call(this,callback);if(calls===2)result[0]={...before[0],extra:new Map()};return result;}});
        if(mode==='constructor-species'){
          const construct=function(length){const result=[];result.length=length;result.extra=new Map();return result;};
          Object.defineProperty(before,'constructor',{value:{[Symbol.species]:construct}});
        }
        api.createRuntimeRenderPayloadOwner('message-port-transfer/1')(state.renderSnapshot.payload);
        const part={changed:[{...before[0],color:'#123456'}]};
        if(mode==='order-map'){part.order=Array.from(before,item=>item.id);Object.defineProperty(part.order,'map',{value:function(callback){const result=Array.prototype.map.call(this,callback);result[0]={...before[0],extra:new Map()};return result;}});}
        assert.throws(()=>receive(api,delta(state,{drawables:part}),state));rejected++;
      }
      const unowned=structuredClone(fresh(api)),old=unowned.renderSnapshot.payload.drawables;
      assert(!api.isPrivateRuntimeRenderData(old));
      const next=receive(api,delta(unowned,{drawables:{changed:[{...old[0],color:'#123456'}]}}),unowned);
      assert(api.isPrivateRuntimeRenderData(next.renderSnapshot.payload.drawables));
      assert(api.isPrivateRuntimeRenderData(next.renderSnapshot.payload.drawables[1]));
      assert(Object.isFrozen(next.renderSnapshot.payload.drawables[1]));
      results.push({rejected,unprovenBaseFullyAdmitted:true});
    }
    assert.deepEqual(results[0],results[1]);return{results};
  }},
], [...inputs], ()=>files);
