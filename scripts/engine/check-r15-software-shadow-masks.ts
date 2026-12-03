import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,relative,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';
import {readRgbaCapture} from '../fixtures/read-rgba-capture.ts';
import {modelPng} from '../fixtures/model-png.ts';
import {referenceScene} from './software-reference-scene.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {hashFile,runEngineGate} from './evidence.ts';

const baselinePath='artifacts/engine-functional/R15/software-whole-image-before/run-Mmd28w/result.json';
const baseline=JSON.parse(readFileSync(baselinePath,'utf8'));assert.equal(baseline.status,'PASS');
for(const[p,h]of Object.entries(baseline.artifactHashes))assert.equal(hashFile(p),h);
const d=baseline.cases[0].details,snapshots=JSON.parse(readFileSync(d.snapshots,'utf8')) as RuntimeRenderSnapshot[];
const generated=resolve('artifacts/engine-functional/r15-shadow-mask-observers/v6'),receiptPath=join(generated,'source-diff.json');
const receipt=JSON.parse(readFileSync(receiptPath,'utf8'));
const player=resolve('target/debug/ai-game-player-shadow-mask-probe.exe'),renderer=join(generated,'mask-renderer.ts'),packagePath=join(d.root,'software-reference-player.json');
mkdirSync('artifacts/engine-functional/r15-software-shadow-masks',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-software-shadow-masks/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-software-shadow-masks.ts',renderer,'studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-shadow-reference-deps',metafile:true,logLevel:'silent'});
const text=(p:string)=>readFileSync(p,'utf8');
function restoreChanges(body:string,source:string){for(const c of receipt.changes.filter((c:{source:string})=>c.source===source)){assert.equal(body.split(c.replacement).length,2);body=body.replace(c.replacement,c.needle);}return body;}
function verifyCopies(){
 for(const[p,h]of Object.entries(receipt.sourceHashes))assert.equal(hashFile(p),h,'Production source changed: '+p);
 for(const[p,h]of Object.entries(receipt.generatedHashes))if(basename(p)!=='Cargo.lock')assert.equal(hashFile(p),h,'Generated source changed: '+p);
 assert.equal(receipt.changes.length,5);assert(receipt.changes.every((c:{count:number})=>c.count===1));
 const source='studio/electron/renderer/webgl3d-renderer.ts';
 let restored=restoreChanges(text(renderer),source).replace(/from (['"])([A-Z]:\/[^'"]+)\1/g,(_m,_q,p:string)=>{
  let local=relative(resolve(dirname(source)),p).replaceAll('\\','/');if(!local.startsWith('.'))local='./'+local;
  const original=text(source),single="from '"+local+"'",double='from "'+local+'"';assert(original.includes(single)||original.includes(double));return original.includes(single)?single:double;
 });assert.equal(restored,text(source));
 assert.equal(restoreChanges(text(join(generated,'mask.wgsl')),'crates/player/src/player-mesh3d.wgsl'),text('crates/player/src/player-mesh3d.wgsl'));
 restored=restoreChanges(text(join(generated,'main.rs')),'crates/player/src/main.rs')
  .replace(/^#\[path = "([^"]+)"\]\nmod ([a-z0-9_]+);/gm,(_m,p:string,name:string)=>{assert.equal(p,(name==='native_ui_bundle'?join(generated,'native_ui_bundle.rs'):resolve('crates/player/src',name+'.rs')).replaceAll('\\','/'));return 'mod '+name+';';})
  .replace(/include_str!\("([^"]+)"\)/g,(_m,p:string)=>{const originals=[...text('crates/player/src/main.rs').matchAll(/include_str!\("([^"]+)"\)/g)].map(m=>m[1]!);const name=p===join(generated,'mask.wgsl').replaceAll('\\','/')?'player-mesh3d.wgsl':originals.find(name=>resolve('crates/player/src',name).replaceAll('\\','/')===p);assert(name,'Unknown include routing: '+p);return 'include_str!("'+name+'")';});
 assert.equal(restored,text('crates/player/src/main.rs'));
 const uiChild=resolve('crates/player/src/native_ui_bundle/state.rs').replaceAll('\\','/');
 assert.equal(text(join(generated,'native_ui_bundle.rs')).replace('#[path = '+JSON.stringify(uiChild)+']\nmod state;','mod state;'),text('crates/player/src/native_ui_bundle.rs'));
 const cargo=text(join(generated,'Cargo.toml')),original=text('crates/player/Cargo.toml');
 const normalized=cargo.replace(/path = "([A-Z]:\/[^"\n]+)"/g,(_m,p:string)=>'path = "'+relative(resolve('crates/player'),p).replaceAll('\\','/')+'"');
 for(const section of ['dependencies','dev-dependencies']){
  const pattern=new RegExp('\\['+section+'\\]([\\s\\S]*?)(?=\\n\\[|$)');
  assert.equal(normalized.match(pattern)?.[1]?.trim(),original.match(pattern)?.[1]?.trim());
 }
 const root=text('Cargo.toml'),tail=cargo.slice(cargo.indexOf('[profile.release]')).replace('[profile.dev.package.ai-game-player-shadow-mask-probe]','[profile.dev.package.ai-game-player]').replace(/path = "([A-Z]:\/[^"\n]+)"/g,(_m,p:string)=>'path = "'+relative(resolve('.'),p).replaceAll('\\','/')+'"');
 assert.equal(tail,root.slice(root.indexOf('[profile.release]')));
 return {productionSourcesUnchanged:Object.keys(receipt.sourceHashes).length,colorClearChanges:5,originalModules:receipt.absoluteOriginalModules.length,originalReceiverHash:hashFile('crates/player/src/shadow-receiver.wgsl'),resolvedDiagnosticLock:hashFile(join(generated,'Cargo.lock')),diagnosticBinary:hashFile(player),performance:'NOT_RUN'};
}
const decode=(x:number)=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
function compare(mask:Uint8Array,actual:Uint8Array){let intersection=0,union=0,referencePixels=0,actualPixels=0;assert.equal(actual.length,mask.length*4);
 for(let p=0;p<mask.length;p++){const a=mask[p]!/255>=.5,b=decode(actual[p*4]!/255)>=.5;assert(Math.abs(actual[p*4]!-actual[p*4+1]!)<=1&&Math.abs(actual[p*4]!-actual[p*4+2]!)<=1,'Mask output is not gray');if(a)referencePixels++;if(b)actualPixels++;if(a&&b)intersection++;if(a||b)union++;}
 assert(referencePixels>1000&&union>1000);return {thresholdLinear:.5,referencePixels,actualPixels,intersection,union,shadowIou:intersection/union};
}
await runEngineGate('R15','r15-render-animation/1','software-shadow-masks','ACTUAL_FULL_PARENT_TEN_EPOCHS_INDEPENDENT_SOFTWARE_SHADOW_MASKS_GENERATED_COLOR_ONLY_OBSERVERS',[
 {id:'generated-observer-source-diff-only-color-clear-and-absolute-original-routing',run:verifyCopies},
 ...snapshots.map(snapshot=>({id:'independent-software-studio-player-shadow-mask-epoch-'+snapshot.tick,async run(){
  const dir=join(out,'tick-'+snapshot.tick);mkdirSync(dir);const reference=referenceScene(d.root,snapshot);
  assert.deepEqual([reference.counters.staticDrawables,reference.counters.animatedDrawables,reference.counters.followers,reference.counters.animatedCorners],[512,128,32,49152]);
  const png=join(dir,'software-mask.png');writeFileSync(png,modelPng(1280,255,720,[0,0,0],(x,y)=>{const v=reference.shadowMask[y*1280+x]!;return[v,v,v];}));files.push(png);
  const studioReport=await captureControllerViewport(join(dir,'studio'),d.root,[snapshot],files,false,false,false,false,false,false,renderer),studio=JSON.parse(text(studioReport));assert.equal(studio.release.owned,0);assert.equal(studio.samples[0].selected.actors.length,32);
  const playerPng=join(dir,'player-mask.png'),r=spawnSync(player,['--package',packagePath,'--smoke','10','--smoke-tick',String(snapshot.tick),'--smoke-capture',playerPng],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:8*1024*1024});
  const processPath=join(dir,'player-process.json');writeFileSync(processPath,JSON.stringify({exit:r.status,error:r.error?.message,stdout:r.stdout,stderr:r.stderr}));files.push(processPath);assert.equal(r.status,0,r.stdout+r.stderr);assert(!r.error);files.push(playerPng);
  const playerReceipt=JSON.parse(r.stdout.trim());assert.equal(playerReceipt.ticksExecuted,snapshot.tick);assert.equal(playerReceipt.framesPresented,10);assert.equal(playerReceipt.drawableCount,672);assert.equal(playerReceipt.controllerWindowConstruction.residentOutputsAfterClose,0);
  const results=[];for(const[backend,path]of[['Studio',join(dir,'studio','frame-0.png')],['Player',playerPng]]){const actual=readRgbaCapture(path!);assert.equal(actual.width,1280);assert.equal(actual.height,720);const measured=compare(reference.shadowMask,actual.pixels);results.push({backend,...measured,status:measured.shadowIou>=.95?'PASS':'FAIL'});}
  const report=join(dir,'comparison.json');writeFileSync(report,JSON.stringify({tick:snapshot.tick,results,referenceCounters:reference.counters,referenceShadow:reference.shadow,defaultColor:'SEPARATE_ofZL78',performance:'NOT_RUN'},null,2));files.push(report);assert(results.every(r=>r.status==='PASS'),JSON.stringify(results));return{tick:snapshot.tick,results,report,studioReport,player:processPath};
 } }))
],['scripts/engine/check-r15-software-shadow-masks.ts','scripts/engine/prepare-shadow-mask-observers.ts','docs/design/R15-CURRENT-GPU-PAYLOAD-SCOPE-OBSERVER-ROUTING-ADDENDUM.json','docs/design/R12-BORROWED-SNAPSHOT-OBSERVER-ROUTING-ADDENDUM.json',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),player,'target/debug/ai-game-player.exe','target/debug/game-runtime.exe',receiptPath,...Object.keys(receipt.generatedHashes),'docs/design/R15-INDEPENDENT-SHADOW-MASK-OBSERVATION-ADDENDUM.json','docs/design/R15-SHADOW-MASK-OBSERVER-BUILD-ROUTING-ADDENDUM.json','docs/design/R15-SHADOW-MASK-CURRENT-VIEWPORT-ROUTING-ADDENDUM.json',baselinePath,packagePath,...Object.keys(baseline.artifactHashes)],()=>files);
