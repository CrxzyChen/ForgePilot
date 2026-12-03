/** Add same-clock input/candidate milestones to the proven64RAF diagnostic. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INPUT-CRITICAL-WINDOW.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const source=resolve('artifacts/engine-product/N08/native-ui-call-anchor-fix-YokMG8/prepare.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
replace('N08-LAYOUT-INVALIDATION-SCOPES.json','N08-INPUT-CRITICAL-WINDOW.json');
const extra=String.raw`
patches['EngineViewport.tsx']=[
 ['        webGlCanvas.dataset.renderTick = String(drawnSnapshot.tick);',
  "        webGlCanvas.dataset.renderTick = String(drawnSnapshot.tick);(globalThis as any).__n08Cadence?.event(reusedPixels?'frame-reused':'frame-published',(globalThis as any).__n08Cadence?.next()??0,drawnSnapshot.tick,drawnSnapshot.sequence);"],
];
patches['webgl3d-renderer.ts']=[...patches['webgl3d-renderer.ts'],
 ['const submitRenderer=(globalThis as any).__n08Cadence?.next()??0;',
  "const submitRenderer=(globalThis as any).__n08Cadence?.next()??0;(globalThis as any).__n08Cadence?.event('candidate-start',submitRenderer,input.snapshot.tick,input.snapshot.sequence);"],
 ["if(asyncIdentity){cpuPhases?.pause();yield 'draw-ready';",
  "if(asyncIdentity){(globalThis as any).__n08Cadence?.event('candidate-ready',submitRenderer,snapshot.tick,snapshot.sequence);cpuPhases?.pause();yield 'draw-ready';"],
 ['  completed=true;',
  "  (globalThis as any).__n08Cadence?.event('candidate-complete',submitRenderer,snapshot.tick,snapshot.sequence);completed=true;"],
];
`;
replace('const append=prior.append',extra+'\nconst append=prior.append');
const inputObserver=String.raw`
const inputAnchor='(window as unknown as {__n08Tick:number}).__n08Tick=next.tick;';
const inputAfter=(inputAnchor+"(globalThis as any).__n08InputObserverVersion='n08-input-publication-gate/1';(globalThis as any).__n08CurrentSession=next.sessionId;(globalThis as any).__n08CurrentGeneration=next.generation;if(inputCommitted){(globalThis as any).__n08Cadence?.event('input-applied',(globalThis as any).__n08Cadence?.next()??0,next.nativeInput?.applied??0,next.tick);(globalThis as any).__n08InputCommit={sessionId:next.sessionId,generation:next.generation,auditId:next.nativeInput?.id,sequence:next.nativeInput?.applied,tick:next.tick};}else{const prior=(globalThis as any).__n08InputCommit;if(prior&&(prior.sessionId!==next.sessionId||prior.generation!==next.generation||prior.auditId!==next.nativeInput?.id))(globalThis as any).__n08InputCommit=undefined;}").replaceAll("'",'"');
assert.equal(code.split(inputAnchor).length,2);code=code.replace(inputAnchor,inputAfter);
`;
replace('const hook=',inputObserver+'\nconst hook=');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-critical-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
