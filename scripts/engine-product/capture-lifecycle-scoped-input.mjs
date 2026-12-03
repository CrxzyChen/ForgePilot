/** Preserve all original 120 input/pixel/budget assertions for both arms. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-block128-promoted.mjs');
const contract=resolve('docs/development/contracts/N08-LIFECYCLE-SCOPED-INPUT.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.hashes))assert.equal(hashFile(p),h,p);
const prepared=JSON.parse(readFileSync(resolve(process.argv[2]),'utf8'));
const method=Object.keys(prepared.artifactHashes).filter(p=>p.endsWith('method.json'))
 .map(p=>JSON.parse(readFileSync(p,'utf8'))).find(p=>p.identity==='n08-studio-window-clock-build-method/1');
assert(['control','candidate'].includes(method.lifecycleTransitionMode));
assert(method.fullOrdinaryBuild);
assert(!JSON.stringify(method).includes('MainFrameGpuObserver'));
const candidate=method.lifecycleTransitionMode==='candidate';
const productEdits=method.edits.filter(e=>e.candidate);
if(candidate)assert.deepEqual([...new Set(productEdits.map(e=>e.path.split(/[\\/]/).at(-1)))].sort((a,b)=>a.localeCompare(b)),
 ['EngineViewport.tsx','Workbench.tsx','viewport-presentation-scheduler.ts','workbench-runtime-store.ts'].sort((a,b)=>a.localeCompare(b)));
else assert.equal(productEdits.length,0);
let code=readFileSync(source,'utf8');
const anchor="const anchor='const out=mkdtempSync';";
assert.equal(code.split(anchor).length,2);
const guard=`const productEdits=method.edits.filter(e=>e.candidate);
assert.equal(method.edits.length-productEdits.length,3);
assert.deepEqual(method.edits.filter(e=>!e.candidate).map(r=>r.path.replaceAll('\\\\','/').split('/').at(-1)).sort(),['main.ts','main.tsx','workbench-runtime-store.ts']);
`;
const originalGuards="assert.equal(method.edits.length,3);\nassert.deepEqual(method.edits.map(r=>r.path.replaceAll('\\\\','/').split('/').at(-1)).sort(),['main.ts','main.tsx','workbench-runtime-store.ts']);";
const extra=`assert.equal(code.split(${JSON.stringify(originalGuards)}).length,2);code=code.replace(${JSON.stringify(originalGuards)},${JSON.stringify(guard)});
patches.push(["'block128-production','ORDINARY120_PRODUCTION_BLOCK128_FULL_UPPER_BOUND'",${JSON.stringify(`'lifecycle-scoped-input-${method.lifecycleTransitionMode}','ORDINARY120_LIFECYCLE_TRANSITION_FULL_UPPER_BOUND'`)}]);
patches.push(["    state.finalRuntime=await command('runtime.read_state');",${JSON.stringify(`    state.lifecycleTransition=await evaluate('window.__n08Transition?.report()??null');${candidate?"assert(state.lifecycleTransition.holds>0&&state.lifecycleTransition.releases>0);assert.equal(state.lifecycleTransition.pending,false);":"assert.equal(state.lifecycleTransition,null);"}\n    state.finalRuntime=await command('runtime.read_state');`)}]);
`;
code=code.replace(anchor,()=>extra+anchor);
code=code.replace('[import.meta.filename,contract,helper]',`[import.meta.filename,contract,helper,${JSON.stringify(contract)},${JSON.stringify(import.meta.filename)}]`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
 (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/lifecycle-transition-input-capture-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({
 mode:method.lifecycleTransitionMode,source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),
 generated,generatedSha256:hashFile(generated),guard,extra},null,2));
await import(pathToFileURL(generated).href);
