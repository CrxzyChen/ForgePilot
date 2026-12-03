import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,copyFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-VIEWPORT-CONTENT-DEPENDENCIES.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
const row=spec.sources.find(r=>r.path.endsWith('EngineViewport.tsx'));assert.equal(hashFile(row.snapshot),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/viewport-content-control-')),candidate=join(out,'EngineViewport.candidate.tsx'),sha=hashFile(row.path);copyFileSync(row.path,candidate);
const run=(name,args)=>{const r=spawnSync(process.execPath,args,{encoding:'utf8',windowsHide:true,timeout:240000,maxBuffer:16*1024*1024});writeFileSync(join(out,name+'.log'),r.stdout+'\n'+r.stderr);assert.equal(r.status,0,name+': '+r.stderr);return r.stdout;};
const prepared=text=>{const lines=text.trim().split(/\r?\n/);return JSON.parse(lines.findLast(s=>s.startsWith('{"prepared":'))).prepared;};
let result;
try{copyFileSync(row.snapshot,row.path);
 const build=prepared(run('build',['scripts/engine-product/prepare-draw-backpressure-timeline.mjs','artifacts/engine-product/N08/studio-commit-clock-build-l5QO0r/result.json','artifacts/engine-product/N08/player-commit-clock-build-laDN2Y/result.json','artifacts/engine-product/N08/studio-launcher-build-y9tIAj/result.json','mixed']));
 const marker=prepared(run('marker',['scripts/engine-product/prepare-input-composed-marker.mjs',build]));
 const page=prepared(run('page',['scripts/engine-product/prepare-input-capture-page.mjs',marker]));
 const capture=run('capture',['scripts/engine-product/capture-input-tail-trace.mjs',page,'continuous']);
 result={build,marker,page,capture,baseline:row,candidate,candidateSha256:sha};
}finally{assert.equal(hashFile(candidate),sha);copyFileSync(candidate,row.path);assert.equal(hashFile(row.path),sha);}
writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({result:join(out,'result.json')}));
