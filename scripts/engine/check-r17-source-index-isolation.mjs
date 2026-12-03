import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {hashFile,readJson} from './evidence.ts';

const matrixPath=resolve('artifacts/engine-functional/r17-cold-build-tail/matrix-dxifmwi6/result.json');
const matrix=readJson(matrixPath),helper=resolve('studio/compiler/native-scene-source-index.ts');
const base=resolve('artifacts/engine-functional/r17-native-scene-source-index');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'isolation-')),bindings=new Map(Object.entries(matrix.bindings).map(([p,h])=>[resolve(p).toLowerCase(),h]));
assert(!bindings.has(helper.toLowerCase()));
for(const[p,h]of Object.entries(matrix.bindings))assert.equal(hashFile(p),h,p);
const graph=await build({entryPoints:['scripts/engine/measure-r17-cold-build-tail.mjs','studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const graphHashes={};
for(const p of Object.keys(graph.metafile.inputs)){const absolute=resolve(p);assert.notEqual(absolute.toLowerCase(),helper.toLowerCase());assert.equal(hashFile(absolute),bindings.get(absolute.toLowerCase()),absolute);graphHashes[absolute]=hashFile(absolute);}
for(const[p,h]of Object.entries(matrix.bindings))assert.equal(hashFile(p),h,p);
const record={identity:'r17-native-scene-source-index-isolation/1',status:'UNWIRED_AND_FROZEN_INPUTS_UNCHANGED',matrix:matrixPath,matrixIdentity:matrix.identity,actorAndServerGraph:graphHashes,frozenInputs:matrix.bindings,helper:{path:helper,sha256:hashFile(helper)},script:{path:resolve(process.argv[1]),sha256:hashFile(process.argv[1])},qualification:'NOT_RUN',formalAdmission:false,limits:'Read-only current actor/server import graph and complete frozen input hashes; no capability registration, build/Player delivery or claim of absence from all possible future dynamic loads. Small helper checks ran during collection; no heavy archive audit or product rebuild was started.'};
const path=join(out,'record.json');writeFileSync(path,JSON.stringify(record,null,2)+'\n');console.log(JSON.stringify({path,sha256:hashFile(path),status:record.status,graphInputs:Object.keys(graphHashes).length,frozenInputs:Object.keys(matrix.bindings).length}));
