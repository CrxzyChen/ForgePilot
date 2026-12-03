/** Separate default-state timing diagnostic; cannot pass the failed full-state gate. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-certificate-preflight-order.mjs');
let code=readFileSync(source,'utf8').replaceAll('N08-CERTIFICATE-PREFLIGHT-ORDER.json','N08-CERTIFICATE-PREFLIGHT-DEFAULT.json')
 .replace("'certificate-preflight-order','ORIGINAL_ACTIVITY_CHECKS_STATE_BEFORE_DEFORMATION_WHOLE_TRANSACTION'","'certificate-preflight-default','DEFAULT_STATE_TIMING_ONLY_FULL_FOREIGN_STATE_GATE_FAILED'");
const anchor='const probePath=';
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,`const foreignStart=probe.indexOf(' const state='),timingStart=probe.indexOf(' const pairs=[];');
assert(foreignStart>0&&timingStart>foreignStart);
probeEdits.push({excluded:probe.slice(foreignStart,timingStart),reason:'Separate default-state diagnostic only; full foreign-state gate remains FAIL and is not replaced.'});
probe=probe.slice(0,foreignStart)+probe.slice(timingStart);
${anchor}`);
const before='code=code.replace(/';assert.equal(code.split(before).length,2);
code=code.replace(before,`edit('assert.equal(r.controls.length,9)','assert.equal(r.controls.length,3)');
edit("decision:reduction>=.10?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED'","decision:'DIAGNOSTIC_ONLY_FULL_FOREIGN_STATE_GATE_FAILED'");
${before}`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-preflight-default-adapter-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),scope:'Timing only on a fresh default context. Prior full-state failure prevents promotion regardless of timing.'},null,2));
await import(pathToFileURL(generated).href);
