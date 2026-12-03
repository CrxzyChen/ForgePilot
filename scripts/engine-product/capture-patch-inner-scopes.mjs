import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-react-stable-cpu.mjs');let code=readFileSync(source,'utf8');assert.equal(code.split('N08-REACT-STABLE-CPU.json').length,3);code=code.replaceAll('N08-REACT-STABLE-CPU.json','N08-PATCH-INNER-SCOPES.json');
const before="'react-stable-cpu','FIRST8_BRACKETED_CPU_CALL_NATIVE_BROWSER_FULL120_NOT_QUALIFICATION'";assert.equal(code.split(before).length,2);code=code.replace(before,"'patch-inner-scopes','FIRST8_PATCH_INNER_CALL_CPU_BROWSER_FULL120_NOT_QUALIFICATION'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/patch-inner-scopes-capture-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
