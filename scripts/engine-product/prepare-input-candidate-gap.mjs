import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {createInputPublicationMilestones} from './input-publication-milestones.mjs';
import {createCandidateGapObserver} from './input-candidate-gap-observer.mjs';
import {instrumentCandidateGap} from './input-candidate-gap-hooks.mjs';
const contract=resolve('docs/development/contracts/N08-INPUT-CANDIDATE-GAP.json');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-candidate-gap-build-adapter-')),transforms=[];
for(const file of ['EngineViewport.tsx','webgl3d-renderer.ts','viewport-presentation-scheduler.ts']){
 const path=resolve('studio/electron/renderer',file);let code=readFileSync(path,'utf8');const edits=[];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
 if(file==='EngineViewport.tsx'){
  replace('    frameSource.publish(props.snapshot);','    frameSource.publish(props.snapshot);\n    if(props.mode===\'game\')(globalThis as any).__n08Milestones?.frame(props.snapshot.tick,props.snapshot.sequence);');
  replace('        webGlCanvas.dataset.renderTick = String(drawnSnapshot.tick);','        webGlCanvas.dataset.renderTick = String(drawnSnapshot.tick);\n        (globalThis as any).__n08Milestones?.publish(webGlCanvas,drawnSnapshot.tick,drawnSnapshot.sequence,reusedPixels);');
 }else if(file==='webgl3d-renderer.ts'){
  const start='function* drawWebGl3DTransaction(input:WebGl3DInput,asyncIdentity?:string):Generator<PresentationYield,WebGlHitRegion[],void>{';
  replace(start,start+'\n  const __n08Candidate=asyncIdentity?(globalThis as any).__n08Milestones?.candidate(input.canvas,input.snapshot.tick,input.snapshot.sequence)??0:0;');
  replace("if(asyncIdentity){cpuPhases?.pause();yield 'draw-ready';", "if(asyncIdentity){(globalThis as any).__n08Milestones?.ready(__n08Candidate,snapshot.tick,snapshot.sequence);cpuPhases?.pause();yield 'draw-ready';");
  replace('  completed=true;','  (globalThis as any).__n08Milestones?.complete(input.canvas,__n08Candidate,snapshot.tick,snapshot.sequence);\n  completed=true;');
 }
 const gap=instrumentCandidateGap(file,code);code=gap.code;edits.push(...gap.edits);
 const target=join(out,file);writeFileSync(target,code);transforms.push({path,sourceHash:hashFile(path),target,targetHash:hashFile(target),edits});
}
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const store='if(inputCommitted)(globalThis as any).__n08FenceTrace?.event(9,0,next.tick,next.nativeInput?.applied??0);';assert.equal(code.split(store).length,2);
code=code.replace(store,'if(inputCommitted){(globalThis as any).__n08FenceTrace?.event(9,0,next.tick,next.nativeInput?.applied??0);(globalThis as any).__n08Milestones?.applied(next.tick,next.sequence??0,next.nativeInput?.applied??0);}');
let hook='';for(const r of transforms)hook+=`if(resolve(file)===${JSON.stringify(r.path)}){const target=${JSON.stringify(r.target)};assert.equal(hashFile(target),${JSON.stringify(r.targetHash)});bindings[target]=hashFile(target);edits.push({path:resolve(file),instrumented:target});return readFileSync(target,'utf8');}\n`;
const observer=`\nObject.assign(globalThis,{__n08Milestones:(${createInputPublicationMilestones.toString()})(),__n08Gap:(${createCandidateGapObserver.toString()})()});\n`;
const anchor="const generated = join(out, 'prepare.mjs');";assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\nreplace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(observer)+';')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),transforms,observer,observerSource:resolve('scripts/engine-product/input-publication-milestones.mjs'),observerHash:hashFile('scripts/engine-product/input-publication-milestones.mjs'),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
