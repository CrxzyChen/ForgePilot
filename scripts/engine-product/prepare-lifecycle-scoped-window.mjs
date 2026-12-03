/** Build candidate changes into the real ordinary entry without editing production sources. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {lifecycleTransitionPatches} from './lifecycle-transition-scoped-patches.mjs';
const contract=resolve('docs/development/contracts/N08-LIFECYCLE-SCOPED-PRESENTATION.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const [p,h]of Object.entries({...spec.sourceHashes,...spec.implementationHashes}))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/lifecycle-transition-build-adapter-'));
const patches=lifecycleTransitionPatches();
patches['workbench-runtime-store.ts'].push([
 '  presentationTransition.observe(initial);',
 '  presentationTransition.observe(initial);\n  Object.assign(globalThis,{__n08Transition:presentationTransition});',
]);
const hook=`  const file = id.split('?')[0];
  const candidatePatches=${JSON.stringify(patches)}[file.split(String.fromCharCode(92)).join('/').split('/').at(-1)];
  if(candidatePatches){code=code.replaceAll('\\r\\n','\\n');for(const[a,b]of candidatePatches){
    assert.equal(code.split(a).length,2,a);edits.push({path:resolve(file),before:a,after:b,candidate:true});code=code.replace(a,()=>b);
  }}`;
const bindings=[import.meta.filename,resolve('scripts/engine-product/lifecycle-transition-scoped-patches.mjs'),
 resolve('scripts/engine-product/runtime-presentation-transition-scoped.candidate.ts'),contract];
const postCheck=`globalThis.__n08CandidateChecks=new Set();
globalThis.__n08CandidateIntegrationPlugin=()=>({name:"n08-candidate-output-check",enforce:"post",transform(code,id){
 const name=id.split('?')[0].split(String.fromCharCode(92)).join('/').split('/').at(-1);
 const markers={"workbench-runtime-store.ts":["presentationTransition","committed-input"],
 "viewport-presentation-scheduler.ts":["suspensionEpoch","isSuspended"],
 "EngineViewport.tsx":["viewport-detached","isSuspended"],
 "Workbench.tsx":["window-hidden","presentationTransition"]}[name];
 if(markers){for(const marker of markers)assert(code.includes(marker),"CANDIDATE_OUTPUT_MISSING:"+name+":"+marker);globalThis.__n08CandidateChecks.add(name);}
}});
`;
const extra=`replace(${JSON.stringify("  const file = id.split('?')[0];")},${JSON.stringify(hook)});\n`+
 `replace(${JSON.stringify("} });\nconst buildSource =")},${JSON.stringify("  if(candidatePatches)return code;\n} });\nconst buildSource =")});\n`+
 `replace('const buildSource =',${JSON.stringify(postCheck+'const buildSource =')});\n`+
 `replace('globalThis.__n08WindowClockPlugin(), ...(options.plugins ?? [])]', 'globalThis.__n08WindowClockPlugin(), globalThis.__n08CandidateIntegrationPlugin(), ...(options.plugins ?? [])]');\n`+
 `replace("const wrapper = join(out, 'main.mjs');",${JSON.stringify('assert.equal(globalThis.__n08CandidateChecks.size,4,"ALL_FOUR_CANDIDATE_MODULE_OUTPUTS");delete globalThis.__n08CandidateIntegrationPlugin;delete globalThis.__n08CandidateChecks;\n'+"const wrapper = join(out, 'main.mjs');")});\n`+
 `replace('const edits = [];',${JSON.stringify('const edits = [];'+bindings.map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join(''))});\n`;
const gpuSource=resolve('scripts/engine-product/prepare-main-frame-gpu.mjs');
let gpuCode=readFileSync(gpuSource,'utf8');
const anchor='code=code.replace(anchor,()=>extra+anchor);';
assert.equal(gpuCode.split(anchor).length,2);
gpuCode=gpuCode.replace(anchor,()=>`code=code.replace(anchor,()=>extra+${JSON.stringify(extra)}+anchor);`);
gpuCode=gpuCode.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
 (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(gpuSource),f)).href));
const gpu=join(out,'prepare-gpu.mjs');writeFileSync(gpu,gpuCode);
const source=resolve('scripts/engine-product/prepare-viz-frame-window.mjs');
let code=readFileSync(source,'utf8');
assert.equal(code.split("resolve('scripts/engine-product/prepare-main-frame-gpu.mjs')").length,2);
code=code.replace("resolve('scripts/engine-product/prepare-main-frame-gpu.mjs')",()=>JSON.stringify(gpu));
code=code.replaceAll('N08-VIZ-FRAME-WINDOW.json','N08-LIFECYCLE-SCOPED-PRESENTATION.json');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
 (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),gpuSource,
 gpuSourceSha256:hashFile(gpuSource),gpu,gpuSha256:hashFile(gpu),patches,contract,contractSha256:hashFile(contract),
 generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
