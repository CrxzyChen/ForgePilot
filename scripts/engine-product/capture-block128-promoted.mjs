/** Keep every original120 pixel/lifecycle assertion; delay only the first PNG read. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-input-diagnostics-off.mjs');
const contract=resolve('docs/development/contracts/N08-INPUT-PUBLICATION-GATE.json');
const helper=resolve('scripts/engine-product/input-publication-gate.mjs');
const promoted={"D:\\game-creator\\studio\\electron\\renderer\\studio-presentation-numeric-cache.ts": "b90124efc887c8a5a2080ce4b7038ea65b00a1218dfa7bba99e63e2bbe97875f", "D:\\game-creator\\studio\\electron\\renderer\\webgl3d-renderer.ts": "7bba0126570b53158cba861e4b60d152c46ba458f1835fd53d06b48df0de9528", "D:\\game-creator\\studio\\electron\\renderer\\EngineViewport.tsx": "924cab24935117c5b5ca08a948f13231fcd0e8207dc5b592636672d8e7447c99", "D:\\game-creator\\studio\\electron\\renderer\\viewport-frame-source.ts": "8ecb2518cc17ad6ac36dc4c7a7a274bbcf945a3470a151dc15342c5b8514b21e", "D:\\game-creator\\studio\\electron\\renderer\\Workbench.tsx": "08bf309d2405b3a5f4d1ac4e8c932d042df358332018721efa99f2d0b3455278"};
Object.assign(promoted,{"D:\\game-creator\\studio\\electron\\renderer\\skin-output-certificate.ts": "6f5fb7291d133abdcfd69184f3404f14f02564b97e854eb898f057cdcad1cb60", "D:\\game-creator\\studio\\electron\\renderer\\selected-skin-output-pool.ts": "44aa4507985f8d42dd5d1b70fb276d16105b7bd5f20d4df598f65bbfa3e6a541"});
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),promoted[row.path]??row.sha256,row.path);
let code=readFileSync(source,'utf8');
const patches=[
 ["'input-diagnostics-off','ORDINARY_INPUT_WITHOUT_OPTIONAL_STAGE_PROFILING_NARROW_UPPER_BOUND'","'block128-production','ORDINARY120_PRODUCTION_BLOCK128_FULL_UPPER_BOUND'"],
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
const anchor='const out=mkdtempSync';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,patches.map(([before,after])=>'replace('+JSON.stringify(before)+','+JSON.stringify(after)+');').join('\n')+'\n'+anchor);
code=code.replace('[import.meta.filename,source,receipt,contract]','[import.meta.filename,source,receipt,contract,'+[import.meta.filename,contract,helper].map(p=>JSON.stringify(p)).join(',')+']');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,path)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pending-input-production-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),helper,helperSha256:hashFile(helper),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
