/** Original666tick complete-state oracle, now with four16tick phase series. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const buildPath=resolve(process.argv[2]),built=JSON.parse(readFileSync(buildPath,'utf8'));
assert.equal(built.status,'PASS');assert.equal(hashFile(built.binary),built.binarySha256);
for(const[p,h]of Object.entries(built.hashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/check-native-tick-phases-parity.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
replace("assert.equal(lines.filter(r=>r.version===\\'native-tick-phases/1\\').length,32);assert.equal(lines.filter(r=>r.version===\\'native-controller-phases/1\\').length,32);",
  "for(const version of [\\'native-tick-phases/1\\',\\'native-controller-phases/1\\',\\'native-world-commit-phases/1\\',\\'native-animation-step-phases/1\\'])assert.equal(lines.filter(r=>r.version===version).length,16);");
replace("'native-tick-phases-parity','ORIGINAL_BASELINE_VS_DIAGNOSTIC666_COMPLETE_EQUIVALENCE'",
  "'world-commit-phases-parity','ORIGINAL666_COMPLETE_STATE_WORLD_AND_ANIMATION_DIAGNOSTIC'");
replace('await import(pathToFileURL(generated).href);',
  'process.argv[2]='+JSON.stringify(built.binary)+';\nawait import(pathToFileURL(generated).href);');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
  (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/world-commit-phases-parity-')),generated=join(out,'run.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),
  buildPath,buildSha256:hashFile(buildPath),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
