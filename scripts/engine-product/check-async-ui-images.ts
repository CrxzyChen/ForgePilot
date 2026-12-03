import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as inspection from '../../studio/compiler/native-ui-image-inspection-v2.ts';
import * as images from '../../studio/compiler/native-ui-images-v2.ts';
import type { RuntimeAssetReference } from '../../studio/contracts/runtime-session-protocol.ts';
import { modelPng } from '../fixtures/model-png.ts';
const baseline=process.argv.includes('--baseline');
mkdirSync('artifacts/engine-product/N02',{recursive:true});
const out=mkdtempSync('artifacts/engine-product/N02/async-ui-images-'+(baseline?'before-':''));
const image=readFileSync('artifacts/engine-functional/r16-ui2-workbench-runtime-boundary/run-TCOV7w/project/assets/neutral-ui.png');
const executable=resolve('target/debug/ai-game-player.exe');
type AsyncInspection=(bytes:Uint8Array,mime:'image/png'|'image/jpeg',budget:number,executable:string,signal?:AbortSignal)=>Promise<inspection.NativeUiImageInspectionV2>;
const inspect=(inspection as typeof inspection & {inspectNativeUiImageAsyncV2?:AsyncInspection}).inspectNativeUiImageAsyncV2;
const cases:{name:string;status:string;detail?:string}[]=[];
const test=async(name:string,run:()=>Promise<void>)=>{try{await run();cases.push({name,status:'PASS'});}catch(error){cases.push({name,status:'FAIL',detail:String(error)});}};
await test('actual-installed-player-same-result-host-loop-progress',async()=>{
  const expected=inspection.inspectNativeUiImageV2(image,'image/png',1024,executable);
  let pulses=0;const timer=setInterval(()=>pulses++,1);
  try {const actual=inspect?await inspect(image,'image/png',1024,executable):inspection.inspectNativeUiImageV2(image,'image/png',1024,executable);assert.deepEqual(actual,expected);assert(pulses>0,'Decoder blocked every host event-loop pulse');}finally{clearInterval(timer);}
});
await test('actual-decoder-rejects-wrong-mime-corruption-and-insufficient-budget',async()=>{
  assert(inspect);
  for(const args of [[image,'image/jpeg',1024],[image,'image/png',1023],[Buffer.alloc(20),'image/png',1024]] as const)
    await assert.rejects(inspect(args[0],args[1],args[2],executable),(e:unknown)=>(e as {code?:string}).code==='NATIVE_UI_IMAGE_INVALID');
});
await test('pre-cancel-and-in-flight-cancel-never-admit',async()=>{
  assert(inspect);
  const before=new AbortController();before.abort();
  await assert.rejects(inspect(image,'image/png',1024,executable,before.signal),(e:unknown)=>(e as {code?:string}).code==='NATIVE_UI_SESSION_STALE');
  const during=new AbortController();const pending=inspect(image,'image/png',1024,executable,during.signal);during.abort();
  await assert.rejects(pending,(e:unknown)=>(e as {code?:string}).code==='NATIVE_UI_SESSION_STALE');
});
await test('async-closure-validates-every-alias-and-keeps-admission-brand',async()=>{
  const sha=createHash('sha256').update(image).digest('hex');
  const resource:RuntimeAssetReference={id:'image:a',kind:'image',projectPath:'assets/a.png',sourceHash:sha};
  const alias:RuntimeAssetReference={...resource,id:'image:b',projectPath:'assets/b.png'};
  const reads:string[]=[];
  const value=await images.prepareNativeUiImagesAsyncV2([resource.id,alias.id],[resource,alias],path=>{reads.push(path);return image},executable);
  assert.deepEqual(reads,[resource.projectPath,alias.projectPath]);assert.equal(images.readNativeUiImagesV2(value),value);
  assert(Object.isFrozen(value));assert(value.every(Object.isFrozen));
  assert.deepEqual(value,images.prepareNativeUiImagesV2([resource.id,alias.id],[resource,alias],()=>image,executable));
  await assert.rejects(images.prepareNativeUiImagesAsyncV2([resource.id,alias.id],[resource,alias],path=>path===alias.projectPath?Buffer.alloc(20):image,executable),(e:unknown)=>(e as {code?:string}).code==='NATIVE_UI_IMAGE_HASH_MISMATCH');
});
await test('async-closure-exact-aggregate-budget-and-unique-overflow',async()=>{
  const contents=new Map<string,Buffer>();const resources:RuntimeAssetReference[]=[];
  for(let i=0;i<5;i++) {
    const bytes=modelPng(8192,255,2048,[i,20,30]);const path=`assets/large-${i}.png`;contents.set(path,bytes);
    resources.push({id:`image:large-${i}`,kind:'image',projectPath:path,sourceHash:createHash('sha256').update(bytes).digest('hex')});
  }
  const read=(path:string)=>contents.get(path)!;
  const exact=await images.prepareNativeUiImagesAsyncV2(resources.slice(0,4).map(r=>r.id),resources,read,executable);
  assert.equal(exact.reduce((sum,r)=>sum+r.decodedBytes,0),256*1024*1024);
  await assert.rejects(images.prepareNativeUiImagesAsyncV2(resources.map(r=>r.id),resources,read,executable),(e:unknown)=>(e as {code?:string}).code==='NATIVE_UI_IMAGE_INVALID');
});
const paths=['studio/compiler/native-ui-image-inspection-v2.ts','studio/compiler/native-ui-images-v2.ts','studio/compiler/native-ui-session-source-v2.ts','studio/workspace/runtime-control-service.ts','scripts/engine-product/check-async-ui-images.ts','docs/development/contracts/N02-ASYNC-UI-IMAGE-ADMISSION.md'];
const result={status:cases.every(c=>c.status==='PASS')?'PASS':'FAIL',cases,sourceHashes:Object.fromEntries(paths.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]))};
writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify({out,...result}));if(result.status!=='PASS')process.exitCode=1;
