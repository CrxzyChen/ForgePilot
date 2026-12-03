import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, symlinkSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
const priorPath='artifacts/engine-functional/R16/studio-canvas-reuse-repetition-1/run-PgGALa/result.json';
const prior=JSON.parse(readFileSync(priorPath,'utf8'));
assert.equal(prior.status,'FAIL');assert.equal(prior.failures.length,2);assert.deepEqual(prior.changedInputs,[]);
for(const[p,h]of Object.entries({...prior.hashes,...prior.artifactHashes}))assert.equal(hashFile(p),h,p);
const previous=resolve('artifacts/engine-functional/r16-studio-canvas-reuse/run-jrTxke');
const base=resolve('artifacts/engine-functional/r16-canvas-eligibility');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),root=join(out,'project'),appRoot=join(out,'app');
cpSync(join(previous,'project'),root,{recursive:true});mkdirSync(join(appRoot,'dist'),{recursive:true});
symlinkSync(join(previous,'app/dist/electron'),join(appRoot,'dist/electron'),'junction');
for(const name of ['target','templates','schemas','third-party','assets'])symlinkSync(resolve(name),join(appRoot,name),'junction');
const readEligibility=`(()=>{
 const canvas=document.querySelector('.game-runtime-editor .engine-viewport-overlay');
 const fiberName=Object.keys(canvas??{}).find(k=>k.startsWith('__reactFiber$'));
 if(!fiberName)throw Error('React host fiber unavailable');
 for(let f=canvas[fiberName];f;f=f.return){
  if(f.memoizedProps?.snapshot?.payload&&f.memoizedProps.mode==='game'){
   if((f.alternate?.memoizedProps?.snapshot?.tick??-1)>f.memoizedProps.snapshot.tick)f=f.alternate;
   const p=f.memoizedProps,payload=p.snapshot.payload;let images,frame;
   for(let h=f.memoizedState;h;h=h.next){const v=h.memoizedState?.current;if(v instanceof Map)images=v.size;if(v?.version&&typeof v.width==='number'&&typeof v.ratio==='number')frame=v;}
   const prior=window.canvasEligibilityPrior;window.canvasEligibilityPrior=payload;
   return {tick:p.snapshot.tick,renderTick:document.querySelector('.game-runtime-editor .engine-viewport-webgl')?.dataset.renderTick,
    mode:p.mode,payloadFrozen:Object.isFrozen(payload),payloadSame:prior===payload,
    arrays:Object.fromEntries(['drawables','cameras','lights','resources'].map(k=>[k,{length:payload[k].length,frozen:Object.isFrozen(payload[k])}])),
    sourceCount:Object.keys(p.assetSources??{}).length,images,frameCached:!!frame,
    framePayloadSame:frame?.version.payload===payload,
    drawables:payload.drawables.map(d=>({space:d.space,primitive:d.primitive,asset:!!d.asset,texture:!!d.texture})),
    paints:window.ui2RasterPaints};
  }
 }
 throw Error('Game viewport props unavailable');
})()`;
let source=readFileSync(join(previous,'probe.mjs'),'utf8');
const header=`const out=${JSON.stringify(previous)},root=${JSON.stringify(join(previous,'project'))},appRoot=${JSON.stringify(join(previous,'app'))};`;
assert(source.includes(header));source=source.replace(header,`const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};`);
const marker=' for(let frame=0;frame<120;frame++){';assert(source.includes(marker));
source=source.replace(marker,()=>` const eligibility=[];for(let sample=0;sample<20;sample++){await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');eligibility.push(await js(${JSON.stringify(readEligibility)}));}await js('window.canvasEligibilityPrior=undefined');write('eligibility',eligibility);throw Error('CANVAS_ELIGIBILITY_DIAGNOSTIC_COMPLETE');\n`+marker);
const main=join(out,'probe.mjs');writeFileSync(main,source);
const syntax=spawnSync(process.execPath,['--check',main],{encoding:'utf8',windowsHide:true});assert.equal(syntax.status,0,syntax.stderr);
const files=[main];
await runEngineGate('R16','r16-game-ui-audio/1','canvas-eligibility','READ_ONLY_OWNED_REACT_PROPS_DIAGNOSTIC_NOT_ACCEPTANCE',[{id:'actual-owned-workbench20-samples-known-source-explicit-early-stop',async run(){
 const electron=createRequire(import.meta.url)('electron') as string,env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(electron,[main],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
 const timer=setTimeout(()=>child.kill(),90000);const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));
 const processPath=join(out,'process.json');writeFileSync(processPath,JSON.stringify({exit,stdout,stderr},null,2));files.push(processPath);
 for(const name of ['eligibility.json','workbench-result.json','failed.png'])if(existsSync(join(out,name)))files.push(join(out,name));
 const result=JSON.parse(readFileSync(join(out,'workbench-result.json'),'utf8'));assert.equal(exit,1);assert.equal(result.status,'FAIL');assert(result.failure.includes('CANVAS_ELIGIBILITY_DIAGNOSTIC_COMPLETE'));assert.equal(result.cycles,0);assert.deepEqual(result.errors,[]);
 const observations=JSON.parse(readFileSync(join(out,'eligibility.json'),'utf8'));assert.equal(observations.length,20);return{out,observations,scope:'Read-only renderer props/hook owner diagnostics from this pinned React bundle. Early stop intentionally preserves failed original-workload receipt; no lifecycle or RSS qualification.'};
}}],['scripts/engine/check-r16-canvas-eligibility.ts',priorPath,...Object.keys(prior.hashes),...Object.keys(prior.artifactHashes)],()=>files);
