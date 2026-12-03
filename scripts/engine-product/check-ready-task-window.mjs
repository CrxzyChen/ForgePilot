/** Keep original PNG/picking/device assertions; observe successful warm task draws. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-gpu-morph-production-window.mjs');
// Replay only the rejected candidate; never mutate or substitute production files.
const restoration=resolve('artifacts/engine-product/N08/ready-task-continuation-before-jk2lc8ki/restoration.json');
const archived=JSON.parse(readFileSync(restoration,'utf8')).candidate;
for(const row of archived)assert.equal(hashFile(row.snapshot),row.sha256);
const archiveMap=Object.fromEntries(archived.filter(r=>r.path.includes('studio')).map(r=>[r.path,r.snapshot]));
const encodedMap=Buffer.from(JSON.stringify(archiveMap)).toString('base64');
const observer=archived.find(r=>r.path.endsWith('controller-viewport-capture.ts'));assert(observer);
let script=readFileSync(source,'utf8');
const marker='code=code.replace(/(^import';
assert.equal(script.split(marker).length,2);
const hook=`if(args.path.endsWith('EngineViewport.tsx')&&!frozen.has(args.path)){
 const ready='      presentPrepared: draw,';assert.equal(contents.split(ready).length,2);
 contents=contents.replace(ready,'      presentPrepared: () => { const ready=draw(); if(ready)(globalThis as any).__n08ReadyTaskPresents=((globalThis as any).__n08ReadyTaskPresents??0)+1; return ready; },');
}
`;
const edits=[
  ["let code=readFileSync(source,'utf8');","let code=readFileSync(new URL("+JSON.stringify(pathToFileURL(observer.snapshot).href)+"),'utf8');"],
  ['model-shadow-pass\\\\.ts)','model-shadow-pass\\\\.ts|viewport-presentation-scheduler\\\\.ts)'],
  ["readFileSync(frozen.get(args.path)??args.path,'utf8')","readFileSync(frozen.get(args.path)??JSON.parse(Buffer.from('"+encodedMap+"','base64').toString())[args.path]??args.path,'utf8')"],
  ["if(args.path.endsWith('EngineViewport.tsx')){",hook+"if(args.path.endsWith('EngineViewport.tsx')){"],
  ['pickingRegions:globalThis.__n08PickingRegions??-1,tick:current.tick','taskPresentations:globalThis.__n08ReadyTaskPresents??0,pickingRegions:globalThis.__n08PickingRegions??-1,tick:current.tick'],
  ["'gpu-morph-production-window','ACTUAL_MORPH_CERTIFICATE_GAME_SCENE_PNG_IDLE_DEVICE_RETIREMENT'","'ready-task-window','ARCHIVED_READY_TASK_GAME_SCENE_LIFECYCLE_NOT_CURRENT_PRODUCTION'"],
  ['assert(game.samples.at(-1).drawBackpressureWaits>0);','assert(game.samples.at(-1).drawBackpressureWaits>0);assert(game.samples.at(-1).taskPresentations>0);assert(scene.samples.at(-1).taskPresentations>0);'],
  ['return{mainDrawWaits:','return{taskPresentations:{game:game.samples.at(-1).taskPresentations,scene:scene.samples.at(-1).taskPresentations},mainDrawWaits:'],
  ['source,contract,','source,contract,'+[import.meta.filename,source,restoration,...archived.map(r=>r.snapshot),'docs/development/contracts/N08-READY-TASK-PRESENTATION.json','docs/development/contracts/N08-READY-TASK-OBSERVER.json','docs/development/contracts/N08-READY-TASK-RAF-CONTINUATION.json'].map(p=>JSON.stringify(p)).join(',')+','],
];
const injection=edits.map(([before,after])=>'replace('+JSON.stringify(before)+','+JSON.stringify(after)+');').join('\n')+'\n';
script=script.replace(marker,injection+marker);
script=script.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,path)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/ready-task-window-adapter-')),generated=join(out,'check.mjs');
writeFileSync(generated,script);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
