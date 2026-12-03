/** Add only scalar input-commit observation to the ordinary diagnostic build. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INPUT-PUBLICATION-GATE.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const before='(window as unknown as {__n08Tick:number}).__n08Tick=next.tick;';
const after=(before+`(globalThis as any).__n08InputObserverVersion='n08-input-publication-gate/1';(globalThis as any).__n08CurrentSession=next.sessionId;(globalThis as any).__n08CurrentGeneration=next.generation;if(inputCommitted){(globalThis as any).__n08InputCommit={sessionId:next.sessionId,generation:next.generation,auditId:next.nativeInput?.id,sequence:next.nativeInput?.applied,tick:next.tick};}else{const prior=(globalThis as any).__n08InputCommit;if(prior&&(prior.sessionId!==next.sessionId||prior.generation!==next.generation||prior.auditId!==next.nativeInput?.id))(globalThis as any).__n08InputCommit=undefined;}`).replaceAll("'",'"');
assert.equal(code.split(before).length,2);code=code.replace(before,after);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,path)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-publication-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),before,after,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
