import assert from 'node:assert/strict';
import { mkdirSync,mkdtempSync,readFileSync,writeFileSync } from 'node:fs';
import { join,resolve,dirname } from 'node:path';
import { runEngineGate,hashFile } from './evidence.ts';
const previous='artifacts/engine-functional/R15/studio-controller-output-recycle-before/run-qJ76Jc/result.json';
const prior=JSON.parse(readFileSync(previous,'utf8'));
mkdirSync('artifacts/engine-functional/r15-output-recycle-oracle',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-output-recycle-oracle/run-')),files:string[]=[];
const sources=['studio/electron/renderer/selected-skin-output-pool.ts','studio/electron/renderer/webgl-animation-skinner.ts'];
await runEngineGate('R15','r15-render-animation/1','studio-controller-output-recycle-oracle-before','BASELINE',[{id:'exact-pre-recycle-pool-and-skinner-addressable-independent-GPU-oracle',run(){
 const targets=new Map(sources.map(s=>[resolve(s),join(out,s.split('/').at(-1)!)]));
 for(const source of sources){assert.equal(hashFile(source),prior.hashes[source]);const text=readFileSync(source,'utf8').replace(/from\s*(['"])(\.\.?\/[^'"]+)\1/gu,(_all,_quote,specifier)=>'from '+JSON.stringify((targets.get(resolve(dirname(source),specifier))??resolve(dirname(source),specifier)).replaceAll('\\','/')));const p=targets.get(resolve(source))!;writeFileSync(p,text);files.push(p);}
 return {originals:files,originalSourceHashes:Object.fromEntries(sources.map(s=>[s,hashFile(s)])),scope:'Only import addressing changed; exact original candidate allocation, dispatch, numeric validation and lease cleanup before recycle. Not performance qualification.'};
}}],['scripts/engine/baseline-r15-studio-controller-output-recycle-oracle.ts','docs/design/R15-STUDIO-CONTROLLER-OUTPUT-RECYCLE-CONTRACT.json',previous,...sources],()=>files);
