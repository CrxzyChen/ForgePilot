import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readdirSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {createAudio2PublicFixture} from './audio2-public-fixture.ts';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {builtinComponentCapabilities} from '../../studio/contracts/component-definitions.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {hashFile,runEngineGate} from './evidence.ts';
const contract='docs/design/R17-PLAYER-LIVE-DECODE-v1.json',base=resolve('artifacts/engine-functional/r17-player-live-decode');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),rows=[],raw=join(out,'observations.json');
const image=createAudio2PublicFixture(join(out,'image'),'mixed'),scene=JSON.parse(readFileSync(join(image.root,image.manifest.scene),'utf8'));
const descriptors=builtinComponentCapabilities(['core','2d']).flatMap(c=>c.components),component=type=>({id:'decode:'+type.split(':')[1],type,enabled:true,data:Object.fromEntries(descriptors.find(d=>d.type===type).fields.map(f=>[f.name,structuredClone(f.default)]))});
const sprite={id:'decode:sprite',name:'Decoded sprite',parentId:null,enabled:true,visible:true,locked:false,order:scene.objects.length,components:[component('core:transform2d'),component('render:sprite2d')]};sprite.components[1].data.texture=image.imageResource.id;scene.objects.push(sprite);image.manifest.builtin_components=[...new Set([...image.manifest.builtin_components,'core:transform2d','render:sprite2d'])];image.manifest.rendering={version:'native-scene-render/1'};
writeFileSync(join(image.root,image.manifest.scene),JSON.stringify(scene));writeFileSync(join(image.root,'scripts/runtime.json'),JSON.stringify(image.manifest));
const model=createControllerProjectFixture(out);
const binary=resolve('target/debug/ai-game-player.exe'),jobs=[{id:'ui-sprite-audio',fixture:image,phases:['model-image-decode','sprite-image-decode','audio-decode']},{id:'controller-full-models',fixture:model,phases:['glb-decode']}];
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],contract,binary,process.execPath,...nativeRuntimeEvidenceSources(),...Object.keys(deps.metafile.inputs)]);
for(const job of jobs){const f=job.fixture;job.package=join(f.root,'decode.player.json');writeFileSync(job.package,JSON.stringify(prepareNativePlayerPackage(f.root,{id:'fixture:decode-'+job.id,name:job.id,version:'1'},f.manifest.scene,'functional-r17').payload));for(const e of readdirSync(f.root,{recursive:true,withFileTypes:true}))if(e.isFile())inputs.add(join(e.parentPath,e.name));}
const parse=text=>text.split(/\r?\n/u).flatMap(line=>{try{return[JSON.parse(line)];}catch{return[];}}),flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');
await runEngineGate('R17','r17-studio-ai-delivery/1','player-live-decode','BASELINE',jobs.map(job=>({id:job.id,run(){
 const row={id:job.id,root:job.fixture.root,package:job.package,phases:job.phases,status:'FAIL'};rows.push(row);
 try{
  for(const enabled of [false,true]){const args=['--package',job.package,'--native-window-input-trace','--profile-frames','60',...(enabled?['--observe-player-resource-decode','native-player-live-decode/1']:[])];const run=spawnSync(binary,args,{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:32*1024*1024});const result={args,exitCode:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr};row[enabled?'selected':'plain']=result;flush();assert(!run.error);assert.equal(run.status,0,run.stderr);const reports=parse(run.stdout),window=reports.find(r=>r.kind==='ai-game-player/window-smoke');assert(window?.ok);assert.equal(window.framesPresented,60);const observed=reports.filter(r=>r.version==='native-player-live-decode/1');if(!enabled){assert.equal(observed.length,0);continue;}assert.equal(observed.length,1);const report=observed[0];row.report=report;assert.equal(report.succeeded,true);assert.equal(report.qualification,'NOT_EVALUATED');assert.equal(report.complete,true);assert.equal(report.outstandingContexts,0);assert(report.owner.startsWith('session:'));assert(Buffer.byteLength(JSON.stringify(report))<=540672);assert.equal(report.data.maxRecords,256);assert.equal(report.data.maxReturnedBytes,524288);for(const phase of job.phases)assert(report.data.records.some(r=>r.phase===phase),phase);for(const record of report.data.records){assert.equal(record.resource.id,'content:sha256/'+record.resource.sha256);assert.equal(hashFile(join(job.fixture.root,record.resource.path)),record.resource.sha256);assert(Number.isFinite(record.elapsedMs)&&record.elapsedMs>=0);}}
  row.status='PASS';return{phases:job.phases,records:row.report.data.records.length,realWindow:true,defaultDisabled:true};
 }catch(error){row.assertion=String(error.stack??error);throw error;}finally{flush();}
}})),[...inputs],()=>[raw]);
