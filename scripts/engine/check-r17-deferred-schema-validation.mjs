import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { deferredSchemaValidator } from '../../studio/resource-validation/deferred-schema-validator.ts';

const base=resolve('artifacts/engine-functional/r17-deferred-schema-validation'); mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const preparation=JSON.parse(readFileSync('artifacts/engine-functional/r17-lazy-schema-validation/prepared-am0ROQ/preparation.json','utf8'));
const cases=[],run=async(id,execute)=>{try{const details=await execute();cases.push({id,status:'PASS',details});}catch(e){cases.push({id,status:'FAIL',error:String(e.stack??e)});}};
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
await run('ordinary-module-import-does-not-compile-selected-schema-slots',async()=>{
 const prototype=Object.getPrototypeOf(Ajv2020.prototype), original=prototype.compile; let calls=0;
 prototype.compile=function(...args){calls++;return Reflect.apply(original,this,args);};
 try{await import('../../studio/workspace/studio-command-registry.ts'); assert.equal(calls,0);}finally{prototype.compile=original;}
 return {actualCompileCalls:calls,preparedStaticSlots:46,scope:'Actual source import graph; Ajv internal meta-schema work is not counted as a selected validator.'};
});
await run('selected-schema-errors-and-inputs-match-original-ajv',()=>{
 const schema={type:'object',additionalProperties:false,required:['version','amount'],properties:{version:{const:'source/1'},amount:{type:'number',minimum:0,maximum:8}}};
 const options={allErrors:true,strict:true,strictNumbers:true};const baseline=new Ajv2020(options).compile(schema);let compiles=0;
 const lazy=deferredSchemaValidator(()=>{compiles++;return new Ajv2020(options).compile(schema);});assert.equal(compiles,0);
 const values=[{version:'source/1',amount:0},{version:'source/1',amount:8},{version:'source/1',amount:3.5},{version:'source/2',amount:3},{version:'source/1',amount:-1},{version:'source/1',amount:9},{version:'source/1',amount:NaN},{version:'source/1',amount:Infinity},{version:'source/1',amount:1,extra:true},null,[],true,{}];
 for(let round=0;round<3;round++)for(const value of values){const before=structuredClone(value),one=baseline(value),errors=structuredClone(baseline.errors);assert.equal(lazy.validate(value),one);assert.deepEqual(lazy.validate.errors,errors);assert.deepEqual(value,before);}
 const identity=lazy.validate;assert.equal(lazy.validate,identity);assert.equal(compiles,1);
 return {comparisons:39,compiles,exactDiagnostics:true,inputMutations:0};
});
await run('distinct-schema-versions-and-unused-domain-remain-isolated',()=>{
 let one=0,two=0,unused=0;
 const a=deferredSchemaValidator(()=>{one++;return new Ajv2020().compile({const:'version/1'});});
 const b=deferredSchemaValidator(()=>{two++;return new Ajv2020().compile({const:'version/2'});});
 deferredSchemaValidator(()=>{unused++;throw Error('Unused domain compiled');});
 assert(a.validate('version/1'));assert(!a.validate('version/2'));const errors=structuredClone(a.validate.errors);assert(b.validate('version/2'));assert.deepEqual(a.validate.errors,errors);assert(!b.validate('version/1'));assert.deepEqual([one,two,unused],[1,1,0]);return {schemaVersions:2,unusedDomainCompiles:0,diagnosticIsolation:true};
});
await run('compile-error-is-propagated-and-never-cached-as-success',()=>{
 let calls=0;const error=Error('Selected static schema compile failure');const lazy=deferredSchemaValidator(()=>{calls++;throw error;});for(let i=0;i<3;i++)assert.throws(()=>lazy.validate,reason=>reason===error);assert.equal(calls,3);return {failures:3,sameError:true,fabricatedSuccess:0};
});
const files=[process.argv[1],'studio/resource-validation/deferred-schema-validator.ts','studio/commands/domains/animation-queries.ts','docs/design/R17-DEFERRED-SCHEMA-CONTRACT-v1.json','docs/design/R17-TYPESCRIPT-LOADING-CONTRACT-v1.json',...preparation.changes.flatMap(c=>[c.path,c.beforeSnapshot]),'artifacts/engine-functional/r17-lazy-schema-validation/prepared-am0ROQ/preparation.json'];
const report={identity:'r17-deferred-schema-validation-control/1',status:cases.every(c=>c.status==='PASS')?'PASS':'FAIL',cases,failures:cases.filter(c=>c.status==='FAIL'),skips:[],hashes:Object.fromEntries(files.map(p=>[p,sha(p)])),qualification:'NOT_RUN',formalAdmission:false};writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({result:join(out,'result.json'),status:report.status,cases:cases.map(c=>({id:c.id,status:c.status}))}));if(report.status!=='PASS')process.exitCode=1;
