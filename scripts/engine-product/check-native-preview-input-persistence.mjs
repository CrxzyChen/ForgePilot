import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { NativePreviewService } from '../../studio/workspace/native-preview-service.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-preview-input-persistence-')),root=join(out,'project');
const baseline=JSON.parse(readFileSync('artifacts/engine-product/N08/studio-engine-profile-prepared-yFn6AX/prepared.json','utf8'));
for(const path of Object.keys(baseline.projectHashes)){const target=join(root,path.slice(baseline.project.length+1));mkdirSync(dirname(target),{recursive:true});copyFileSync(path,target);}
const put=(path,value)=>writeFileSync(join(root,path),typeof value==='string'?value:JSON.stringify(value,null,2));
const manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8'));assert.equal(manifest.version,'game-project/10');manifest.persistence='native-persistence-mailbox/2';put('scripts/runtime.json',manifest);
const project=JSON.parse(readFileSync(join(root,'project.aigame.json'),'utf8'));project.id='local:native-preview-lifecycle';project.name='Neutral preview lifecycle';put('project.aigame.json',project);
const scene=JSON.parse(readFileSync(join(root,manifest.scene),'utf8'));const second={...manifest,scene:'scenes/second.game.json',modules:manifest.modules.map(m=>m.id==='module:combined'?{...m,source:'scripts/second.ts'}:m)};
put('scenes/second.game.json',{...scene,id:'fixture:second',name:'Second'});put('scripts/second.json',second);put('scripts/scenes.json',{version:'native-scene-catalog/1',scenes:{'fixture:second':{manifest:'scripts/second.json'}}});
put('scripts/combined.ts',`import {defineSystem} from '@aigame/sdk';
export const update=defineSystem({onFixedUpdate(ctx){
 const s=ctx.getState()||{downs:0,releases:0,held:false,receipts:0};const held=ctx.readInput('input:neutral')===1;
 if(held!==s.held){if(held)s.downs++;else s.releases++;s.held=held;}
 if(ctx.tick===0)ctx.controlAudio({voice:'voice:neutral',control:{op:'play',clip:'clip:neutral-tone',looping:true}});
 if(s.downs===2&&s.releases===2&&!s.save)s.save=ctx.requestSave('focus');
 if(s.save&&!s.ack){const r=ctx.takePersistenceResult(s.save);if(r){if(r.outcome.status!=='saved')throw Error('SAVE_FAILED');if(ctx.takePersistenceResult(s.save)!==null)throw Error('DUPLICATE_SAVE_RECEIPT');s.receipts++;s.ack=ctx.requestSave('ack');}}
 if(s.downs===3&&s.releases===3&&s.receipts===1&&!s.travel){s.travel=ctx.requestScene('fixture:second');ctx.requestSave('after-old');}
 if(s.travel){const result=ctx.takePersistenceResult(s.travel);if(result)throw Error('SCENE_RECEIPT:'+JSON.stringify(result));}
 ctx.writeField('fixture:ui','fixture:ui-state','/text','Inputs '+s.downs+'/'+s.releases);ctx.setState(s);
}});`);
put('scripts/second.ts',`import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){const s=ctx.getState()||{scene:'second',receipts:0};if(!s.save)s.save=ctx.requestSave('second');if(s.save&&!s.ack){const r=ctx.takePersistenceResult(s.save);if(r){if(r.outcome.status!=='saved')throw Error('SECOND_SAVE_FAILED');s.receipts++;s.ack=ctx.requestSave('second-ack');}}ctx.writeField('fixture:ui','fixture:ui-state','/text','Second '+ctx.tick);ctx.setState(s);}});`);
const saveRoot=join(root,'.aigame/local/native-preview-saves'),service=new NativePreviewService({projectRoot:root,executable:resolve('target/release/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
const report={status:'RUNNING',root,saveRoot,cases:[],inputs:[]};
async function check(name,body){const row={name,status:'RUNNING'};report.cases.push(row);row.evidence=await body();row.status='PASS';}
async function waitFile(name){const path=join(saveRoot,name+'.json'),end=performance.now()+10000;while(!existsSync(path)&&performance.now()<end){await delay(100);const state=await service.execute('player.preview.status',{});report.lastState=state;assert.notEqual(state.status,'failed',JSON.stringify(state));}assert(existsSync(path),'MISSING_SAVE:'+name+':'+JSON.stringify(report.lastState));const envelope=JSON.parse(readFileSync(path,'utf8'));assert.equal(envelope.gameId,project.id);assert.equal(envelope.sha256,createHash('sha256').update(JSON.stringify([1,envelope.gameId,envelope.dataVersion,envelope.payload])).digest('hex'));return{path,envelope};}
async function input(op){const owner=service.snapshot().owner;const row=JSON.parse(execFileSync('python',['-X','utf8',resolve('scripts/engine-product/native-preview-window-input.py'),owner,op,project.name],{encoding:'utf8',windowsHide:true}));report.inputs.push(row);await delay(150);}
try{
 await check('native-input-focus-loss-and-single-save-receipt',async()=>{const started=await service.execute('player.preview.start',{});await delay(500);await input('focus');await input('down');await input('blur');await input('focus');await input('down');await input('up');const focus=await waitFile('focus'),ack=await waitFile('ack');return{started,focus,ack};});
 await check('sdk-scene-replacement-cancels-old-save',async()=>{await input('down');await input('up');const second=await waitFile('second'),ack=await waitFile('second-ack');assert(!existsSync(join(saveRoot,'after-old.json')));const stopped=await service.execute('player.preview.stop',{});assert(stopped.terminal&&!stopped.forced&&stopped.processRetired);assert.equal(stopped.status,'stopped');return{second,ack,stopped};});
 await check('explicit-scene-restart-and-save-survives-scratch-retirement',async()=>{const before=readFileSync(join(saveRoot,'focus.json'));const started=await service.execute('player.preview.start',{scene:'scenes/second.game.json'});await delay(500);const stopped=await service.execute('player.preview.stop',{});assert.equal(stopped.status,'stopped');assert(stopped.terminal&&!stopped.forced);assert.deepEqual(readFileSync(join(saveRoot,'focus.json')),before);return{started,stopped};});
 await check('failed-tick-emits-no-save-and-refuses-continuation',async()=>{put('scripts/combined.ts',`import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){ctx.requestSave('never');throw Error('FAIL_BEFORE_COMMIT');}});`);await service.execute('player.preview.start',{}).catch(()=>{});const end=performance.now()+10000;while(!service.snapshot().processRetired&&performance.now()<end){await delay(100);await service.execute('player.preview.status',{});}const failed=service.snapshot();assert.equal(failed.status,'failed');assert(failed.processRetired);assert(!existsSync(join(saveRoot,'never.json')));await assert.rejects(service.execute('player.preview.resume',{}));return failed;});
 report.status='PASS_INPUT_FOCUS_SCENE_PERSISTENCE_NOT_LATENCY';
}catch(error){report.status='FAIL';report.error=String(error.stack??error);report.errorCode=error.code;report.failedState=service.snapshot();process.exitCode=1;}
finally{await service.dispose().catch(error=>{report.disposalError=String(error);process.exitCode=1;});writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out,status:report.status,error:report.error}));}
