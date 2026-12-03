import assert from 'node:assert/strict';
import {StudioFrameMatrixCache} from '../../studio/electron/renderer/studio-frame-matrix-cache.ts';
import {StudioPresentationMatrixCache} from '../../studio/electron/renderer/studio-presentation-numeric-cache.ts';
import {createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';
import {readJson,hashFile,runEngineGate} from './evidence.ts';
const baseline=process.argv.includes('--baseline');
const basis='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json',prior=readJson(basis),paths=prior.cases[0].details.frames;
const frames=paths.map(p=>{assert.equal(hashFile(p),prior.hashes[p]);return readJson(p);});
const own=value=>createRuntimeRenderPayloadOwner('message-port-transfer/1')({activeSceneId:'scene:test',cameras:[],drawables:value,lights:[],resources:[]}).drawables;
const borrow=(cache,input,resolve)=>cache.borrowPrivate?cache.borrowPrivate(input,resolve):resolve(input);
const prepare=input=>{assert(input.worldMatrix.every(Number.isFinite));return Float32Array.from(input.worldMatrix);};
await runEngineGate('R18','r18-engine-qualification/1',baseline?'frame-matrix-borrow-baseline':'frame-matrix-borrow',baseline?'BASELINE':'FRAME_OWNERSHIP_WORK_AND_NUMERIC_SCOPE_NOT_QUALIFICATION',[
 {id:'six-actual672drawable-private-graphs-resolve-once-per-frame-eight-consumers-exact-values',run(){
  let resolutions=0,total=0;const numeric=new StudioPresentationMatrixCache(prepare),scratch=new Float32Array(16);
  for(const f of frames){const drawables=own(structuredClone(f.payload.drawables)),frame=new StudioFrameMatrixCache(prepare);numeric.begin();
   const resolve=d=>{resolutions++;return numeric.getInto(d.id,d,'world',d.worldMatrix,scratch);};
   for(let pass=0;pass<8;pass++)for(const d of drawables){assert.deepEqual(borrow(frame,d,resolve),prepare(d));total++;}
   numeric.finish();
  }
  assert.equal(resolutions,6*672,'PRIVATE_FRAME_MUST_RESOLVE_EACH_DRAWABLE_ONLY_ONCE');return{drawables:672,frames:6,reads:total,numericResolutions:resolutions};
 }},
 {id:'ordinary-mutable-shallow-frozen-and-changing-getters-keep-live-read-semantics',run(){
  const matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];let calls=0;
  for(const kind of ['mutable','frozen','getter']){let value=[...matrix];const input=kind==='getter'?Object.freeze({get worldMatrix(){return value;}}):{worldMatrix:value};if(kind==='frozen')Object.freeze(input);
   const frame=new StudioFrameMatrixCache(prepare),resolve=d=>{calls++;return prepare(d);};
   assert.equal(borrow(frame,input,resolve)[12],0);value[12]=7;assert.equal(borrow(frame,input,resolve)[12],7);value=[...matrix];if(kind==='getter')assert.equal(borrow(frame,input,resolve)[12],0);
  }assert.equal(calls,7);return{cases:3,resolutions:calls};
 }},
 {id:'private-borrow-scratch-isolation-resolver-failure-capacity-disabled-and-new-frame',run(){
  const inputs=own(Array.from({length:4100},(_,i)=>({...structuredClone(frames[0].payload.drawables[0]),id:'drawable:borrow-'+i}))),input=inputs[0];
  const scratch=new Float32Array(16);let calls=0;
  const resolve=d=>{calls++;scratch.set(prepare(d));return scratch;},frame=new StudioFrameMatrixCache(prepare);
  const first=borrow(frame,input,resolve);scratch.fill(99);assert.deepEqual(first,prepare(input));assert.equal(borrow(frame,input,resolve),first);assert.equal(calls,1);
  const other=d=>{calls++;return prepare(d);};assert.notEqual(borrow(frame,input,other),first);assert.equal(calls,2);
  assert.throws(()=>borrow(frame,input,()=>{throw Error('PREPARE_FAILED');}),/PREPARE_FAILED/);
  assert.throws(()=>borrow(frame,input,()=>new Float32Array(15)),/STUDIO_MATRIX_OUTPUT_SHAPE/);
  assert.equal(borrow(frame,input,other)[0],prepare(input)[0]);assert.equal(calls,2);
  const detached=frame.get(input,'private-presentation',[]);detached.fill(44);assert.deepEqual(frame.get(input,'private-presentation',[]),prepare(input));
  assert.deepEqual(borrow(frame,input,resolve),prepare(input));assert.equal(calls,3);
  const next=new StudioFrameMatrixCache(prepare);assert.deepEqual(borrow(next,input,resolve),prepare(input));assert.equal(calls,4);
  const disabled=new StudioFrameMatrixCache(prepare,false);borrow(disabled,input,resolve);borrow(disabled,input,resolve);assert.equal(calls,6);assert.equal(disabled.report().entries,0);
  const pressure=new StudioFrameMatrixCache(prepare);for(const d of inputs)assert.deepEqual(borrow(pressure,d,resolve),prepare(d));
  assert.equal(pressure.report().entries,4096);assert(pressure.report().retainedBytesEstimate<=4*1024*1024);
  const before=calls;borrow(pressure,inputs[4099],resolve);borrow(pressure,inputs[4099],resolve);assert.equal(calls,before+2);
  return{capacity:4096,inputs:4100,bypassReads:2,scratchIsolated:true,changedResolverReprepared:true,failedPreparationNotStored:true,newFrameIndependent:true,disabledEntries:0};
 }}
],[process.argv[1],basis,...paths,'docs/testing/R18-FRAME-MATRIX-BORROW-v1.json','studio/electron/renderer/studio-frame-matrix-cache.ts','studio/electron/renderer/studio-presentation-numeric-cache.ts','studio/electron/renderer/webgl3d-renderer.ts','studio/workspace/native-runtime-publication.ts']);
