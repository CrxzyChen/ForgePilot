import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/joint-matrix-last-lane-adapter-'));
function derive(name,source,edit){let code=readFileSync(source,'utf8');const edits=[];const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};edit(replace);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
 const generated=join(out,name+'.mjs');writeFileSync(generated,code);writeFileSync(generated+'.derivation.json',JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));return generated;}
const base=derive('base',resolve('scripts/engine-product/check-joint-matrix-reuse-gpu.mjs'),replace=>{
 replace('N08-JOINT-MATRIX-REUSE.json','N08-JOINT-MATRIX-REUSE-LAST-LANE.json');
 replace('1+ids.slice(1).filter(n=>n!==ids[0]).length','1+ids.slice(0,7).filter(n=>n!==ids[7]).length');
});
const tolerance=derive('tolerance',resolve('scripts/engine-product/check-joint-matrix-reuse-legacy-tolerance.mjs'),replace=>{
 replace("resolve('scripts/engine-product/check-joint-matrix-reuse-gpu.mjs')",JSON.stringify(base));
 replace("'joint-matrix-reuse-legacy-tolerance-gpu'","'joint-matrix-last-lane-tolerance-gpu'");
 replace('[source,legacy,strict,import.meta.filename]', '[source,legacy,strict,import.meta.filename,'+JSON.stringify(import.meta.filename)+']');
});
await import(pathToFileURL(tolerance).href);
