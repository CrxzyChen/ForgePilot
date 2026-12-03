/** Ordinary entry with a byte-bound private palette candidate override. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-block128-production.mjs');
let code=readFileSync(source,'utf8');
const anchor="for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)";
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>`Object.assign(promoted,{"D:\\\\game-creator\\\\studio\\\\electron\\\\renderer\\\\skin-output-certificate.ts":"6f5fb7291d133abdcfd69184f3404f14f02564b97e854eb898f057cdcad1cb60"});\n`+anchor);
code=code.replace(anchor,()=>"Object.assign(promoted,{\"D:\\\\game-creator\\\\studio\\\\animation\\\\native-controller-palette.ts\": \"935941eaebc80a7d4abe027b0865597030adaab058cef66878b61c688771f51f\"});\n"+anchor);
// Bind the exact current accepted certificate pair; the palette source is still original.
code=code.replace(anchor,()=>`Object.assign(promoted,{"D:\\\\game-creator\\\\studio\\\\electron\\\\renderer\\\\selected-skin-output-pool.ts":"44aa4507985f8d42dd5d1b70fb276d16105b7bd5f20d4df598f65bbfa3e6a541"});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/bounds-joint-reuse-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
