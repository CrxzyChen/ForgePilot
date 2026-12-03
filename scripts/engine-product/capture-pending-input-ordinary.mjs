/** Keep every original120 pixel/lifecycle assertion; delay only the first PNG read. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-input-diagnostics-off.mjs');
const contract=resolve('docs/development/contracts/N08-INPUT-PUBLICATION-GATE.json');
const helper=resolve('scripts/engine-product/input-publication-gate.mjs');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
let code=readFileSync(source,'utf8');
const patches=[
 ["'input-diagnostics-off','ORDINARY_INPUT_WITHOUT_OPTIONAL_STAGE_PROFILING_NARROW_UPPER_BOUND'","'pending-input-ordinary','ORDINARY120_PENDING_INPUT_CUTOVER_FULL_UPPER_BOUND'"],
 ["import assert from 'node:assert/strict';","import assert from 'node:assert/strict';\nimport {inputPublicationGate} from "+JSON.stringify(pathToFileURL(helper).href)+";"],
 ['      let accepted;',`      row.publicationGate={polls:[],startedAt:performance.now()};
      const expectedPublication={...inputIdentity,auditId:row.ack.auditId,sequence:row.ack.inputSequence,ackTick:row.ack.tick};let publicationReady=false;
      for(let poll=0;poll<256&&performance.now()-row.startedAt<2000;poll++){
        const sampled=await evaluate('(()=>{const c=document.querySelector(".game-runtime-editor .engine-viewport-webgl");return{version:window.__n08InputObserverVersion,status:window.__n08RuntimeStatus,sessionId:window.__n08CurrentSession,generation:window.__n08CurrentGeneration,commit:window.__n08InputCommit??null,renderTick:c?.dataset.renderTick??null,resourceError:document.querySelector(".game-runtime-editor .engine-model-resource-status")?.textContent??null};})()');
        const result=inputPublicationGate(sampled,expectedPublication);row.publicationGate.polls.push({sampled,result,observedAt:performance.now()});
        if(result.ready){publicationReady=true;row.publicationGate.readyAt=performance.now();break;}await delay(2);
      }
      assert(publicationReady,'INPUT_PUBLICATION_TIMEOUT');
      let accepted;`],
];
const candidatePath=resolve('artifacts/engine-product/N08/pending-input-cutover-candidate-5wys4_16/candidate.json');
const candidate=JSON.parse(readFileSync(candidatePath,'utf8'));
const prepared=JSON.parse(readFileSync(resolve(process.argv[2]),'utf8'));
const methods=Object.keys(prepared.artifactHashes).filter(p=>p.endsWith('method.json')).map(p=>JSON.parse(readFileSync(p,'utf8')));
const method=methods.find(m=>m.identity==='n08-studio-window-clock-build-method/1');
assert.equal(method.candidateObservation,'bounded256-cutover-pairs/1');
assert.deepEqual(method.productSubstitutions,candidate.sources.map(({path,candidate,sha256})=>({path,candidate,sha256})));
const measurementContract=resolve('docs/development/contracts/N08-PENDING-INPUT-ORDINARY.json');
for(const row of JSON.parse(readFileSync(measurementContract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256);
for(const row of candidate.sources)assert.equal(hashFile(row.candidate),row.sha256);
patches.push(["    state.finalRuntime=await command('runtime.read_state');",`    state.pendingInputCutovers=await evaluate('window.__n08PendingInputCutovers??[]');
    assert(state.pendingInputCutovers.length>0&&state.pendingInputCutovers.length<=256);
    for(const pair of state.pendingInputCutovers)assert(pair.length===2&&pair.every(Number.isSafeInteger)&&pair[1]>pair[0]);
    state.finalRuntime=await command('runtime.read_state');`]);
const anchor='const out=mkdtempSync';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,patches.map(([before,after])=>'replace('+JSON.stringify(before)+','+JSON.stringify(after)+');').join('\n')+'\n'+anchor);
code=code.replace('[import.meta.filename,source,receipt,contract]','[import.meta.filename,source,receipt,contract,'+[import.meta.filename,contract,helper,candidatePath,measurementContract].map(p=>JSON.stringify(p)).join(',')+']');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,path)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pending-input-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),helper,helperSha256:hashFile(helper),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
