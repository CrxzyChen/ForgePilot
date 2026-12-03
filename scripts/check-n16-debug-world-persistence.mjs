// Run the unchanged N16-02 behavior assertions against the N16-03 source inventory.
// Only the evidence root and relative import resolution are rebound; old evidence stays immutable.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const original='scripts/check-n16-debug-progress-persistence.mjs';
const root='artifacts/engine-product/N16/04-debug-world-persistence';
const source=readFileSync(original,'utf8');
const prior='artifacts/engine-product/N16/02-debug-progress-load';
assert.equal(source.split(prior).length,2);
const rebound=source.replace(prior,root).replace(/from '(\.\.\/[^']+)'/g,(_,p)=>'from '+JSON.stringify(pathToFileURL(resolve('scripts',p)).href));
const generated=resolve(root,'current-persistence-check.mjs');
writeFileSync(generated,rebound,{flag:'wx'});
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
writeFileSync(resolve(root,'rebound-original-persistence.json'),JSON.stringify({original,originalSha256:sha(original),adapterSha256:sha('scripts/check-n16-debug-world-persistence.mjs'),generated,generatedSha256:sha(generated),candidateSha256:sha(resolve(root,'sources-candidate-01.json')),changes:['evidence/source-inventory root','equivalent absolute ESM imports'],assertionsUnchanged:true},null,2)+'\n',{flag:'wx'});
await import(pathToFileURL(generated).href);
