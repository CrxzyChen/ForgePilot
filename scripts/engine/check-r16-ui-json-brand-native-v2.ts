import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, runEngineGate, type EngineCase } from './evidence.ts';

const contractPath=process.argv[2]!;
const spec=JSON.parse(readFileSync(contractPath,'utf8'));
for(const [p,h] of Object.entries(JSON.parse(readFileSync(join(dirname(contractPath),'preparation-bindings.json'),'utf8')))) assert.equal(hashFile(p),h,p);
assert.equal(hashFile(spec.hostSource),spec.hostSourceSha256);
let host=readFileSync(spec.hostCandidate,'utf8');
for(const e of [...spec.hostEdits].reverse()){assert.equal(host.split(e.after).length,2);host=host.replace(e.after,()=>e.before);}
assert.equal(host,readFileSync(spec.hostSource,'utf8').replaceAll('\r\n','\n'));
const out=mkdtempSync(join(dirname(contractPath),'native-'));
const sourceMap=new Map([[resolve(spec.source),readFileSync(spec.candidate,'utf8')],[resolve(spec.hostSource),readFileSync(spec.hostCandidate,'utf8')]]);
const inputs=new Set<string>([contractPath,join(dirname(contractPath),'preparation-bindings.json'),spec.source,spec.candidate,spec.hostSource,spec.hostCandidate,process.argv[1]!,process.execPath,'scripts/engine/evidence.ts','package-lock.json']);
const artifacts:string[]=[];
const cases:EngineCase[]=[];
for(const entry of ['scripts/engine/check-r16-ui-publication.ts','scripts/engine/check-r16-ui-validation-allocation.ts','scripts/engine/check-r16-ui-host-v2.ts']) {
 const name=entry.split('/').at(-1)!.replace('.ts',''),path=join(out,name+'.mjs');
 const result=await build({entryPoints:[entry],bundle:true,platform:'node',format:'esm',packages:'external',outfile:path,metafile:true,logLevel:'silent',plugins:[{name:'private-source-bound-ui-json-owner',setup(b){b.onLoad({filter:/[\\/](native-ui-publication-v2|native-ui-host-v2)[.]ts$/},args=>{
   const contents=sourceMap.get(resolve(args.path));if(!contents)return;return{contents,loader:'ts',resolveDir:dirname(args.path)};
 });}}]});
 for(const p of Object.keys(result.metafile.inputs))inputs.add(p);
 artifacts.push(path);
 cases.push({id:'unchanged-original-body-'+name,run(){
  const result=spawnSync(process.execPath,[path],{windowsHide:true,encoding:'utf8',timeout:180000,maxBuffer:2*1024*1024});
  const log=join(out,name+'-process.json');writeFileSync(log,JSON.stringify({exit:result.status,stdout:result.stdout,stderr:result.stderr},null,2));artifacts.push(log);
  const match=result.stdout.match(/; (D:[^\r\n]+)\r?\n?$/m);let receipt:string|undefined;
  if(match){receipt=join(match[1]!,'result.json');if(existsSync(receipt))artifacts.push(receipt);}
  assert.equal(result.status,0,result.stderr||result.stdout);
  assert(receipt,'Original gate receipt missing');const gate=JSON.parse(readFileSync(receipt,'utf8'));assert.equal(gate.status,'PASS');assert.deepEqual(gate.changedInputs,[]);assert.deepEqual(gate.skips,[]);
  for(const p of Object.keys(gate.artifactHashes)){artifacts.push(p);}
  return{receipt,originalCaseIds:gate.cases.map((c:{id:string})=>c.id),originalCaseCount:gate.cases.length,productChanged:false,privateCandidate:true};
 }});
}
await runEngineGate('R16',spec.identity,'ui-json-brand-native','PRIVATE_CURRENT_SOURCE_UI_HOST_AND_STRICT_ORIGINAL_BODIES_NOT_PRODUCT_ACCEPTANCE',cases,[...inputs],()=>[...new Set(artifacts)]);
