import assert from 'node:assert/strict';
import { mkdirSync,mkdtempSync,writeFileSync } from 'node:fs';
import { checkCurrent,negativeControls } from './layered/boundaries.ts';
mkdirSync('artifacts/engine-product/N11',{recursive:true});
const out=mkdtempSync('artifacts/engine-product/N11/boundaries-');
const cases:any[]=[];
for(const [name,run] of [['actual-dependencies',checkCurrent],['forbidden-edge-controls',negativeControls]] as const) {
 try{cases.push({name,status:'PASS',details:run()});}catch(error){cases.push({name,status:'FAIL',error:String(error),stack:(error as Error).stack});}
}
const report={version:'n11-boundaries/1',status:cases.every(x=>x.status==='PASS')?'PASS':'FAIL',cases,
implementationQualification:'NOT_PROVEN_BY_DEPENDENCY_CHECK',legacyPlatformDebt:'SEE_ACTUAL_SURVIVING_PATH_COUNT'};
writeFileSync(out+'/result.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({out,...report}));
assert.equal(report.status,'PASS');
