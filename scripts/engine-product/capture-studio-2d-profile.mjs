import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const template=resolve('scripts/engine-product/check-studio-engine-profile.mjs'),contract=resolve('docs/development/contracts/N08-TWOD-PROFILE-WINDOW.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/twod-profile-adapter-'));
let code=readFileSync(template,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('assert.equal(p.profile.total,4200);',"assert.equal(p.profile.preset,'2d');assert.equal(p.profile.total,4200);");
replace("assert(g);assert.equal(g.dpi,1);", "assert(g);assert.equal(g.background.renderer,'webgl2-sprite-linear-overlay');assert.equal(g.dpi,1);");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[template,contract,import.meta.filename].map(p=>JSON.stringify(p.replaceAll('\\','/'))).join(',')+',');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(template),p)).href));
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({template,templateSha256:hashFile(template),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
