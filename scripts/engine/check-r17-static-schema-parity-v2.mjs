import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import { mikktspaceBundlePlugin } from '../mikktspace-bundle-plugin.mjs';
const preparationPath='artifacts/engine-functional/r17-lazy-schema-validation/prepared-am0ROQ/preparation.json';
const preparation=JSON.parse(readFileSync(preparationPath,'utf8'));
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const base=resolve('artifacts/engine-functional/r17-static-schema-parity');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const inputs=[process.argv[1],preparationPath,'scripts/mikktspace-bundle-plugin.mjs','package-lock.json',...preparation.changes.flatMap(c=>[c.path,c.beforeSnapshot]),'studio/resource-validation/deferred-schema-validator.ts'];
const beforeHashes=Object.fromEntries(inputs.map(p=>[p,sha(p)]));
const entry=join(out,'entry.ts');writeFileSync(entry,preparation.changes.map((c,i)=>`import { __r17StaticSlots as slots${i} } from ${JSON.stringify(resolve(c.path).replaceAll('\\','/'))};`).join('\n')+'\nexport const slots = ['+preparation.changes.map((c,i)=>`{path:${JSON.stringify(c.path)}, slots:slots${i}}`).join(',')+'];\n');
const modules={};
for(const epoch of ['before','after']){
 const captured=new Map(preparation.changes.map(c=>[resolve(c.path).replaceAll('\\','/'),c]));
 const directory=join(out,epoch);mkdirSync(directory);
 await build({configFile:false,logLevel:'error',plugins:[mikktspaceBundlePlugin(),{name:'r17-private-static-validator-evidence',enforce:'pre',load(id){const change=captured.get(id.replaceAll('\\','/'));if(!change)return null;let text=readFileSync(epoch==='before'?change.beforeSnapshot:change.path,'utf8'); const entries=change.validators.map(v=>`{name:${JSON.stringify(v.name)}, get validate(){return ${v.name}${epoch==='before'?'':'.validate'};}}`);text+='\nexport const __r17StaticSlots = ['+entries.join(',')+'];\n';return text;}}],build:{outDir:directory,emptyOutDir:true,target:'node22',sourcemap:true,lib:{entry,formats:['es'],fileName:()=> 'slots.mjs'},rolldownOptions:{external:id=>id==='typescript'||id==='electron'||id.startsWith('node:')}}});
 modules[epoch]=await import(pathToFileURL(join(directory,'slots.mjs')).href);
}
const docs=new Map();for(const path of readdirSync('schemas').filter(p=>p.endsWith('.json'))){const value=JSON.parse(readFileSync(join('schemas',path),'utf8'));if(value.$id)docs.set(value.$id,value);}
function dereference(reference,root){const [id,fragment='']=reference.split('#');const document=id?docs.get(id):root;if(!document)return null;const node=fragment.split('/').slice(1).reduce((v,key)=>v?.[key.replaceAll('~1','/').replaceAll('~0','~')],document);return {schema:fragment?node:document,root:document};}
function generate(schema,root,variant=0,depth=0){
 if(depth>20||!schema||typeof schema!=='object')return null;
 if(schema.$ref){const r=dereference(schema.$ref,root);return r?generate(r.schema,r.root,variant,depth+1):null;}
 if('const' in schema)return schema.const;if(schema.enum)return schema.enum[variant%schema.enum.length];
 const alternatives=schema.oneOf??schema.anyOf;if(alternatives){const selected=alternatives[variant%alternatives.length];const combined={...schema,...selected,required:[...new Set([...(schema.required??[]),...(selected.required??[])])],properties:{...schema.properties,...selected.properties}};delete combined.oneOf;delete combined.anyOf;return generate(combined,root,variant,depth+1);}
 if(schema.allOf){const parts=schema.allOf.map(s=>generate(s,root,variant,depth+1));if(parts.every(p=>p&&typeof p==='object'&&!Array.isArray(p)))return Object.assign({},...parts);return parts[0];}
 let type=Array.isArray(schema.type)?schema.type[variant%schema.type.length]:schema.type;
 type??=schema.properties||schema.required?'object':schema.items?'array':schema.pattern?'string':undefined;
 if(type==='object'){const result={};const keys=new Set(schema.required??[]);if(variant%2)for(const key of Object.keys(schema.properties??{}))keys.add(key);for(const key of keys)result[key]=generate(schema.properties?.[key]??{},root,variant,depth+1);return result;}
 if(type==='array'){const count=Math.max(schema.minItems??0,variant%2?1:0);return Array.from({length:count},(_,i)=>generate(Array.isArray(schema.items)?schema.items[i]:schema.items,root,variant,depth+1));}
 if(type==='number'||type==='integer'){let n=Math.max(schema.minimum??0,typeof schema.exclusiveMinimum==='number'?schema.exclusiveMinimum+1:0);if(schema.multipleOf)n=Math.ceil(n/schema.multipleOf)*schema.multipleOf;return n;}
 if(type==='boolean')return false;if(type==='null')return null;
 if(type==='string'){
  const minimum=schema.minLength??1,maximum=schema.maxLength??256;
  const prefix=schema.pattern?.match(/^\^([a-z][a-z0-9_-]*:)/u)?.[1];
  const directory=schema.pattern?.match(/^\^([a-zA-Z0-9_/-]+\/)/u)?.[1], suffix=schema.pattern?.match(/((?:\\\.[a-z0-9_-]+)+)\$$/u)?.[1]?.replaceAll('\\.','.');
  const candidates=[directory&&suffix?directory+'neutral'+suffix:null,prefix?prefix+'neutral':null,'animation:neutral','component:neutral','animation-instance:neutral','neutral.json','animations/neutral.json','0'.repeat(Math.max(minimum,64)),'neutral','x'.repeat(minimum),'', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'].filter(v=>typeof v==='string'&&v.length>=minimum&&v.length<=maximum);
  return candidates.find(v=>!schema.pattern||new RegExp(schema.pattern,'u').test(v))??candidates[0]??'x';
 }
 return null;
}
const rows=[];let comparisons=0,positive=0,negative=0;
for(let i=0;i<preparation.changes.length;i++){
 const before=modules.before.slots[i],after=modules.after.slots[i];assert.equal(before.path,after.path);assert.equal(before.slots.length,after.slots.length);
 for(let index=0;index<before.slots.length;index++){
  const old=before.slots[index],now=after.slots[index];assert.equal(old.name,now.name);const expected=old.validate,actual=now.validate;assert.equal(now.validate,actual);assert.deepEqual(actual.schema,expected.schema);
  const schema=expected.schema,probes=[null,undefined,false,true,0,-1,NaN,Infinity,'',[],{},...Array.from({length:12},(_,variant)=>generate(schema,schema,variant))];
  let positives=0,negatives=0;
  for(const value of probes){const beforeValue=structuredClone(value),afterValue=structuredClone(value);const pass=expected(beforeValue),errors=structuredClone(expected.errors);assert.equal(actual(afterValue),pass,`${before.path}/${old.name}`);assert.deepEqual(actual.errors,errors);assert.deepEqual(afterValue,beforeValue);if(pass){positives++;positive++;}else{negatives++;negative++;}comparisons++;}
  rows.push({path:before.path,slot:old.name,positiveProbes:positives,negativeProbes:negatives,sameSchema:true,exactErrorParity:true,inputParity:true,positiveCoverage:positives?'PASS':'NOT_RUN'});
 }
}
assert.equal(rows.length,46);assert(rows.every(r=>r.negativeProbes>0));
for(const [p,h]of Object.entries(beforeHashes))assert.equal(sha(p),h,p);
const files=(directory)=>readdirSync(directory,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(directory,e.name)):[join(directory,e.name)]);
const report={identity:'r17-static-schema-byte-policy-parity/1',status:rows.every(r=>r.positiveProbes>0)?'PASS':'INCOMPLETE_POSITIVE_COVERAGE',scope:'Every changed private static validator against exact prechange schema/options; current public compiler/SDK/MCP checks remain separately required.',rows,comparisons,positive,negative,failures:rows.filter(r=>r.positiveProbes===0),skips:[],hashes:beforeHashes,artifacts:Object.fromEntries(files(out).map(p=>[p,sha(p)])),qualification:'NOT_RUN',formalAdmission:false};const reportPath=join(out,'result.json');writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({result:reportPath,status:report.status,slots:46,comparisons,positive,negative,missingPositive:report.failures.map(r=>({path:r.path,slot:r.slot}))}));if(report.status!=='PASS')process.exitCode=1;
