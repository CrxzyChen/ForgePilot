import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const profilePath=process.argv[2]??'docs/testing/R18-STANDALONE-PLAYER-WINDOW-v1.json',profile=readJson(profilePath);
assert.equal(hashFile(profile.sourceJourney.path),profile.sourceJourney.sha256);
const seeds=readJson(profile.sourceJourney.path),base=resolve('artifacts/engine-functional/r18-standalone-player-window');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),artifacts=[],inputs=[process.argv[1],profilePath,profile.sourceJourney.path];
const ordinary=new Map();
const jobs=seeds.flatMap(seed=>{
 assert.equal(seed.status,'PASS');
 const root=join(out,seed.id,'portable');mkdirSync(root,{recursive:true});
 for(const[p,h]of Object.entries(seed.build.files)){const from=join(seed.build.outputDirectory,p),to=join(root,p);assert.equal(hashFile(from),h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);inputs.push(from,to);}
 return profile.modes.map(mode=>({seed,root,mode}));
});
const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({profile,jobs:jobs.map(({seed,root,mode})=>({preset:seed.id,root,mode,packageFiles:seed.build.files})),actorsStarted:0},null,2)+'\n');inputs.push(preactor);
await runEngineGate('R18','r18-engine-qualification/1','P92-01-standalone-player-window','ACTUAL_PORTABLE_WINDOW_CAPTURE_AND_CONTROLLED_DEVICE_REBUILD_NOT_QUALIFICATION',jobs.map(({seed,root,mode})=>({id:seed.id+'/'+mode,run(){
 const folder=join(out,seed.id,mode);mkdirSync(folder);const cwd=join(folder,'empty-cwd');mkdirSync(cwd);
 const png=join(folder,'frame.png'),exe=join(root,basename(seed.build.executable));
 const args=['--smoke',String(profile.frames),'--smoke-tick',String(profile.tick),'--smoke-capture',png];
 const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,PATH:join(process.env.SystemRoot,'System32'),TMP:cwd,TEMP:cwd,...(mode==='controlled-device-rebuild'?{AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME:'1'}:{})};
 const child=spawnSync(exe,args,{cwd,env,windowsHide:true,encoding:'utf8',timeout:60000,maxBuffer:32*1024*1024});
 const row={preset:seed.id,mode,root,executable:exe,args,cwd,status:'FAIL',process:{exit:child.status,signal:child.signal,error:child.error?.message,stdout:child.stdout,stderr:child.stderr},qualification:'NOT_RUN',formalAdmission:false};
 try{
  assert.equal(child.error,undefined);assert.equal(child.status,0,child.stdout+child.stderr);assert.equal(child.signal,null);
  const report=JSON.parse(child.stdout.trim());row.report=report;
  assert.equal(report.ok,true);assert.equal(report.kind,'ai-game-player/window-smoke');assert.equal(report.renderer,'wgpu-surface');assert.equal(report.framesPresented,profile.frames);assert.equal(report.ticksExecuted,profile.tick);assert.equal(report.drawableCount,profile.expectedDrawables[seed.id]);assert.equal(report.capturedGpuFrame,true);
  assert.equal(report.deviceRecoveryAttempts,mode==='ordinary'?0:1);
  const pixels=readFileSync(png);assert.equal(pixels.subarray(0,8).toString('hex'),'89504e470d0a1a0a');row.image={path:png,sha256:hashFile(png),width:pixels.readUInt32BE(16),height:pixels.readUInt32BE(20)};assert(row.image.width>0&&row.image.height>0);artifacts.push(png);
  if(seed.id!=='2d'){
   const controller=report.controllerWindowConstruction;assert(controller);assert.equal(controller.resources.actualMeshReads,4);assert(controller.passes.mainSubmissions>0);assert(controller.passes.shadowSubmissions>0);assert.equal(controller.residentOutputsAfterClose,0);
  }
  assert(report.nativeUiRetirement);assert.equal(report.nativeUiRetirement.after.glyphResidency.entries,0);assert.equal(report.nativeUiRetirement.after.glyphResidency.leasedEntries,0);assert.equal(report.nativeUiRetirement.after.glyphResidency.payloadBytes,0);
  if(mode==='ordinary')ordinary.set(seed.id,pixels);else{assert(ordinary.has(seed.id));assert(pixels.equals(ordinary.get(seed.id)),'Recovered final pixels differ from ordinary capture');row.exactRecoveryPixels=true;}
  for(const[p,h]of Object.entries(seed.build.files))assert.equal(hashFile(join(root,p)),h);row.packagePreserved=true;row.status='PASS';
  return{frames:report.framesPresented,tick:report.ticksExecuted,drawables:report.drawableCount,capture:row.image,deviceRecoveryAttempts:report.deviceRecoveryAttempts,normalExit:true,packagePreserved:true,exactRecoveryPixels:row.exactRecoveryPixels??null};
 }catch(error){row.error=String(error.stack??error);throw error;}
 finally{const p=join(folder,'observations.json');writeFileSync(p,JSON.stringify(row,null,2)+'\n');artifacts.push(p);}
}})),inputs,()=>artifacts);
