/** Apply isolated numeric cancellation code before the unchanged cost observers. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const manifest=resolve(process.argv[6]),spec=JSON.parse(readFileSync(manifest,'utf8'));
for(const r of spec.sources){assert.equal(hashFile(r.path),r.originalSha256);assert.equal(hashFile(r.candidate),r.sha256);}
const source=resolve('scripts/engine-product/prepare-target-resource-parts.mjs');let code=readFileSync(source,'utf8');
const mapping=Object.fromEntries(spec.sources.map(r=>[r.path.replaceAll('\\','/'),{path:r.candidate.replaceAll('\\','/'),sha256:r.sha256}]));
const override=`const numericOverride=${JSON.stringify(mapping)}[resolve(file).replaceAll(String.fromCharCode(92),'/')];if(numericOverride){assert.equal(hashFile(numericOverride.path),numericOverride.sha256);bindings[numericOverride.path]=numericOverride.sha256;bindings[${JSON.stringify(manifest.replaceAll('\\','/'))}]=hashFile(${JSON.stringify(manifest.replaceAll('\\','/'))});code=readFileSync(numericOverride.path,'utf8');if(file.endsWith('studio-presentation-numeric-cache.ts'))return code;}\n`;
const before="replace('let hook=`','let hook=`'+observer);";assert.equal(code.split(before).length,2);code=code.replace(before,"replace('let hook=`','let hook=`'+"+JSON.stringify(override)+"+observer);");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cancel-numeric-window-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),manifest,manifestSha256:hashFile(manifest),override,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
