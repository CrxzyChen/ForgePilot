/** Add only scalar input-commit observation to the ordinary diagnostic build. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INPUT-PUBLICATION-GATE.json');
const promoted={"D:\\game-creator\\studio\\electron\\renderer\\studio-presentation-numeric-cache.ts": "b90124efc887c8a5a2080ce4b7038ea65b00a1218dfa7bba99e63e2bbe97875f", "D:\\game-creator\\studio\\electron\\renderer\\webgl3d-renderer.ts": "7bba0126570b53158cba861e4b60d152c46ba458f1835fd53d06b48df0de9528", "D:\\game-creator\\studio\\electron\\renderer\\EngineViewport.tsx": "924cab24935117c5b5ca08a948f13231fcd0e8207dc5b592636672d8e7447c99", "D:\\game-creator\\studio\\electron\\renderer\\viewport-frame-source.ts": "8ecb2518cc17ad6ac36dc4c7a7a274bbcf945a3470a151dc15342c5b8514b21e", "D:\\game-creator\\studio\\electron\\renderer\\Workbench.tsx": "08bf309d2405b3a5f4d1ac4e8c932d042df358332018721efa99f2d0b3455278"};
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),promoted[row.path]??row.sha256,row.path);
const manifest=resolve(process.argv[6]),spec=JSON.parse(readFileSync(manifest,'utf8'));
for(const r of spec.sources){assert.equal(hashFile(r.path),r.originalSha256);assert.equal(hashFile(r.candidate),r.sha256);}
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const before='(window as unknown as {__n08Tick:number}).__n08Tick=next.tick;';
const after=(before+`(globalThis as any).__n08InputObserverVersion='n08-input-publication-gate/1';(globalThis as any).__n08CurrentSession=next.sessionId;(globalThis as any).__n08CurrentGeneration=next.generation;if(inputCommitted){(globalThis as any).__n08InputCommit={sessionId:next.sessionId,generation:next.generation,auditId:next.nativeInput?.id,sequence:next.nativeInput?.applied,tick:next.tick};}else{const prior=(globalThis as any).__n08InputCommit;if(prior&&(prior.sessionId!==next.sessionId||prior.generation!==next.generation||prior.auditId!==next.nativeInput?.id))(globalThis as any).__n08InputCommit=undefined;}`).replaceAll("'",'"');
assert.equal(code.split(before).length,2);code=code.replace(before,after);
const mapping=Object.fromEntries(spec.sources.map(r=>[r.path.replaceAll(String.fromCharCode(92),'/'),{path:r.candidate.replaceAll(String.fromCharCode(92),'/'),sha256:r.sha256}]));
const override=`const override=${JSON.stringify(mapping)}[resolve(file).replaceAll(String.fromCharCode(92),'/')];if(override){assert.equal(hashFile(override.path),override.sha256);bindings[override.path]=override.sha256;bindings[${JSON.stringify(manifest.replaceAll(String.fromCharCode(92),'/'))}]=hashFile(${JSON.stringify(manifest.replaceAll(String.fromCharCode(92),'/'))});return readFileSync(override.path,'utf8');}
`;
const profileAnchor='code = code.replace(/';assert.equal(code.split(profileAnchor).length,2);
const hookAnchor='  if (resolve(file) === main) {';
code=code.replace(profileAnchor,()=>`replace(${JSON.stringify(hookAnchor)},${JSON.stringify(override+hookAnchor)});
`+profileAnchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,path)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/block128-production-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),before,after,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
