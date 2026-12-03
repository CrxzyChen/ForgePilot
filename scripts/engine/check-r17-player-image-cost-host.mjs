import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {NativePlayerImageCostObserver} from '../../studio/compiler/native-player-image-cost.ts';
import {NativeResourcePreparationCostObserver} from '../../studio/compiler/native-resource-preparation-cost.ts';
import {prepareNativeUiImagesV2} from '../../studio/compiler/native-ui-images-v2.ts';
import {inspectNativeUiImageV2} from '../../studio/compiler/native-ui-image-inspection-v2.ts';
import {modelPng} from '../fixtures/model-png.ts';
import {readJson,runEngineGate} from './evidence.ts';
const contract='docs/design/R17-RESOURCE-DECODE-DELIVERY-v2.json',base=resolve('artifacts/engine-functional/r17-player-image-cost-host');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[];
const executable=resolve('target/debug/ai-game-player.exe'),sha=b=>createHash('sha256').update(b).digest('hex');
const fixturePath='artifacts/engine-functional/r17-player-decode-cost/run-0m86kb37/result.json',fixture=readJson(fixturePath).cases.find(c=>c.id==='model-image');
const ref={id:fixture.metadata.id,kind:'image',projectPath:fixture.metadata.path,sourceHash:fixture.metadata.sha256};
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');
const mutations=[
 ['version',v=>v.version='unknown/1'],['qualification',v=>v.qualification='PASS'],['unknown-field',v=>v.pointer=1],['owner',v=>v.cost.records[0].resource.id='resource:wrong'],
 ['hash',v=>v.cost.records[0].resource.sha256='0'.repeat(64)],['path',v=>v.cost.records[0].resource.path='../bad'],['input-bytes',v=>v.cost.records[0].inputBytes++],
 ['phase',v=>v.cost.records[0].phase='audio-decode'],['nested',v=>v.cost.records[0].nestingDepth=1],['relation',v=>v.cost.records[0].inputRelation='embedded-in-resource'],
 ['negative-time',v=>v.cost.records[0].elapsedMs=-1],['null-time',v=>v.cost.records[0].elapsedMs=null],['panic',v=>v.cost.records[0].panicked=true],
 ['failed-output',v=>{v.succeeded=false;v.inspection=null;v.error='TEST';v.cost.records[0].succeeded=false;}],['payload',v=>v.cost.records[0].outputPayloadBytes++],
 ['inspection-payload',v=>v.inspection.decodedBytes++],['elements',v=>v.cost.records[0].elementCount=0],['error-code',v=>v.cost.records[0].errorCode='FORGED'],
 ['inflight',v=>v.cost.inFlightRecords=1],['drops',v=>v.cost.droppedRecords=1],['budget',v=>v.cost.maxReturnedBytes++],['incomplete',v=>v.cost.complete=false],
 ['missing-record',v=>v.cost.records=[]],['extra-record',v=>v.cost.records.push(v.cost.records[0])],['inner-field',v=>v.cost.records[0].pointer=1],
];
const cases=[{id:'strict-player-response-and-detached-ownership',run(){
 const observer=new NativePlayerImageCostObserver(),selection=observer.select(ref,fixture.report.cost.records[0].inputBytes);const parsed=selection.consume(fixture.selected.stdout,0,false);assert.deepEqual(parsed,fixture.report.inspection);const first=observer.snapshot();first.records[0].resource.path='mutated';assert.equal(observer.snapshot().records[0].resource.path,ref.projectPath);assert.throws(()=>selection.consume(fixture.selected.stdout,0,false),{code:'NATIVE_RESOURCE_DECODE_REPORT_INVALID'});
 const rejected=[];for(const[id,mutate]of mutations){const v=structuredClone(fixture.report);mutate(v);const o=new NativePlayerImageCostObserver(),s=o.select(ref,fixture.report.cost.records[0].inputBytes);assert.throws(()=>s.consume(JSON.stringify(v),v.succeeded?0:1,false),{code:'NATIVE_RESOURCE_DECODE_REPORT_INVALID'});assert.equal(o.snapshot().records.length,0);assert.equal(o.snapshot().unreportedInspections,1);assert.equal(o.snapshot().inFlightInspections,0);rejected.push(id);}
 rows.push({id:'strict',status:'PASS',rejected,report:observer.snapshot(),scope:'Retained real Player response with deliberate corruptions, not 25 media decodes.'});flush();return{rejected:rejected.length,detached:true};
}},{id:'actual-image-alias-and-real-decoder-failure',run(){
 const image=modelPng(2,255,3),refs=['image:a','image:b'].map((id,i)=>({id,kind:'image',projectPath:`assets/${i}.png`,sourceHash:sha(image)})),observer=new NativeResourcePreparationCostObserver(true);let reads=0;
 const images=prepareNativeUiImagesV2(refs.map(r=>r.id),refs,()=>{reads++;return image;},executable,observer);assert.equal(images.length,2);assert.equal(reads,2);assert.equal(observer.player.snapshot().records.length,1);assert.equal(observer.snapshot().records.length,1);assert.equal(observer.snapshot().records[0].references.length,2);
 const bad=Buffer.from(image);bad[bad.length-1]^=1;const failed=new NativeResourcePreparationCostObserver(true);assert.throws(()=>prepareNativeUiImagesV2(['image:a'],[{...refs[0],sourceHash:sha(bad)}],()=>bad,executable,failed),{code:'NATIVE_UI_IMAGE_INVALID'});const failReport=failed.player.snapshot();assert.equal(failReport.records.length,1);assert.equal(failReport.records[0].succeeded,false);assert.equal(failReport.records[0].outputPayloadBytes,null);assert.equal(failReport.complete,true);
 rows.push({id:'actual-images',status:'PASS',reads,compiler:observer.snapshot(),player:observer.player.snapshot(),failedCompiler:failed.snapshot(),failedPlayer:failReport});flush();return{actualSuccessfulDecodes:1,actualFailedDecodes:1,aliases:2};
}},{id:'bounds-and-inflight-unknown-reports',run(){
 const observer=new NativePlayerImageCostObserver(),shortRef={...ref,id:'r:a',projectPath:'a.png'},shortReply=structuredClone(fixture.report);shortReply.cost.records[0].resource={id:shortRef.id,path:shortRef.projectPath,sha256:shortRef.sourceHash};let requested=0;for(let i=0;i<160;i++){const s=observer.select(shortRef,fixture.report.cost.records[0].inputBytes);requested++;if(s)s.consume(JSON.stringify(shortReply),0,false);}const report=observer.snapshot();assert.equal(report.records.length,128);assert.equal(report.droppedInspections,32);assert.equal(report.complete,false);assert(Buffer.byteLength(JSON.stringify(report))<262144);
 const pending=new NativePlayerImageCostObserver(),selection=pending.select(ref,1);assert.equal(pending.snapshot().complete,false);assert.equal(pending.snapshot().inFlightInspections,1);assert.throws(()=>selection.consume('',null,true),{code:'NATIVE_RESOURCE_DECODE_REPORT_INVALID'});assert.equal(pending.snapshot().unreportedInspections,1);assert.equal(pending.snapshot().inFlightInspections,0);
 const byteLimited=new NativePlayerImageCostObserver(),large={...ref,projectPath:'a'.repeat(1024),id:'r:'+ 'b'.repeat(200)};let accepted=0;for(let i=0;i<128;i++){const s=byteLimited.select(large,fixture.report.cost.records[0].inputBytes);if(s){const value=structuredClone(fixture.report);value.cost.records[0].resource={id:large.id,path:large.projectPath,sha256:large.sourceHash};s.consume(JSON.stringify(value),0,false);accepted++;}}assert(accepted>0&&accepted<128);assert.equal(byteLimited.snapshot().droppedInspections,128-accepted);assert(Buffer.byteLength(JSON.stringify(byteLimited.snapshot()))<262144);
 rows.push({id:'bounds',status:'PASS',requested,report,byteReport:byteLimited.snapshot(),unreported:pending.snapshot(),scope:'Controlled retained-response admission; authoritative inspector work is separately exercised in actual image case.'});flush();return{count:128,dropped:32,byteBoundBeforeCount:true};
}},{id:'pre-decode-rejection-has-no-live-inspection',run(){
 const observer=new NativePlayerImageCostObserver(),image=modelPng(2,255,3);
 assert.throws(()=>inspectNativeUiImageV2(image,'image/png',-1,executable,()=>observer.select(ref,image.length)),{code:'NATIVE_UI_IMAGE_INVALID'});
 assert.equal(observer.snapshot().inFlightInspections,0);assert.equal(observer.snapshot().records.length,0);
 rows.push({id:'pre-decode',status:'PASS',report:observer.snapshot()});flush();return{unstartedInspectionNotReserved:true};
}}];
await runEngineGate('R17','r17-studio-ai-delivery/1','player-image-cost-host','BASELINE',cases,[process.argv[1],contract,fixturePath,executable,process.execPath,...Object.keys(deps.metafile.inputs)],()=>[raw]);
