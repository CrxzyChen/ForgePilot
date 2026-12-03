import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { build } from 'esbuild';
import { hashFile, runEngineGate, type EngineCase } from './evidence.ts';

const contractPath=process.argv[2]!,uiBuildPath=process.argv[3]!;
const spec=JSON.parse(readFileSync(contractPath,'utf8'));
for(const [p,h] of Object.entries(JSON.parse(readFileSync(join(dirname(contractPath),'preparation-bindings.json'),'utf8')))) assert.equal(hashFile(p),h,p);
const uiBuild=JSON.parse(readFileSync(uiBuildPath,'utf8'));assert.equal(uiBuild.status,'PASS');assert.equal(uiBuild.commandExit,0);
for(const [p,h] of Object.entries({...uiBuild.hashes,...uiBuild.artifactHashes}))assert.equal(hashFile(p),h,p);
let host=readFileSync(spec.hostCandidate,'utf8');
for(const e of [...spec.hostEdits].reverse()){assert.equal(host.split(e.after).length,2);host=host.replace(e.after,()=>e.before);}
assert.equal(host,readFileSync(spec.hostSource,'utf8').replaceAll('\r\n','\n'));
const out=mkdtempSync(join(dirname(contractPath),'native-'));
const sourceMap=new Map([[resolve(spec.source),readFileSync(spec.candidate,'utf8')],[resolve(spec.hostSource),readFileSync(spec.hostCandidate,'utf8')]]);
const inputs=new Set<string>([contractPath,join(dirname(contractPath),'preparation-bindings.json'),spec.source,spec.candidate,spec.hostSource,spec.hostCandidate,process.argv[1]!,process.execPath,'scripts/engine/evidence.ts','package-lock.json',uiBuildPath]);
const artifacts:string[]=[];
const pathEdits:Array<{source:string;sourceSha256:string;start:number;end:number;before:string;after:string}>=[];
function originalModulePaths(path:string,contents:string){
 const ast=ts.createSourceFile(path,contents,ts.ScriptTarget.Latest,true),edits:Array<{start:number;end:number;before:string;after:string}>=[];
 function visit(n:ts.Node){
  if(ts.isPropertyAccessExpression(n)&&ts.isMetaProperty(n.expression)&&n.expression.keywordToken===ts.SyntaxKind.ImportKeyword&&n.expression.name.text==='meta'){
   const value=n.name.text==='url'?pathToFileURL(path).href:n.name.text==='dirname'?dirname(path):n.name.text==='filename'?path:undefined;
   if(value!==undefined)edits.push({start:n.getStart(ast),end:n.end,before:n.getText(ast),after:JSON.stringify(value)});
  }ts.forEachChild(n,visit);
 }visit(ast);
 for(const e of [...edits].sort((a,b)=>b.start-a.start))contents=contents.slice(0,e.start)+e.after+contents.slice(e.end);
 for(const e of edits)pathEdits.push({source:path,sourceSha256:hashFile(path),...e});
 return contents;
}
const cases:EngineCase[]=[];
for(const entry of ['scripts/engine/check-r16-ui-json-override-v2.ts']) {
 const name=entry.split('/').at(-1)!.replace('.ts',''),path=join(out,name+'.mjs');
 const result=await build({entryPoints:[entry],bundle:true,platform:'node',format:'esm',packages:'external',outfile:path,metafile:true,logLevel:'silent',plugins:[{name:'private-source-and-original-module-paths',setup(b){b.onLoad({filter:/[.]ts$/},args=>{
   const contents=sourceMap.get(resolve(args.path))??readFileSync(args.path,'utf8');return{contents:originalModulePaths(args.path,contents),loader:'ts',resolveDir:dirname(args.path)};
 });}}]});
 for(const p of Object.keys(result.metafile.inputs))inputs.add(p);
 artifacts.push(path);
 cases.push({id:'supplemental-override-body-'+name,run(){
  const result=spawnSync(process.execPath,[path,...(name==='check-r16-ui-json-override-v2'?[uiBuildPath]:[])],{windowsHide:true,encoding:'utf8',timeout:180000,maxBuffer:2*1024*1024});
  const log=join(out,name+'-process.json');writeFileSync(log,JSON.stringify({exit:result.status,stdout:result.stdout,stderr:result.stderr},null,2));artifacts.push(log);
  const match=result.stdout.match(/; (D:[^\r\n]+)\r?\n?$/m);assert(match,'Original gate receipt missing: '+result.stderr);
  const receipt=join(match[1]!,'result.json');artifacts.push(receipt);const gate=JSON.parse(readFileSync(receipt,'utf8'));
  for(const p of Object.keys(gate.artifactHashes))artifacts.push(p);
  assert.equal(result.status,0,result.stderr||JSON.stringify(gate.failures));assert.equal(gate.status,'PASS');assert.deepEqual(gate.changedInputs,[]);assert.deepEqual(gate.skips,[]);
  return{receipt,originalCaseIds:gate.cases.map((c:{id:string})=>c.id),originalCaseCount:gate.cases.length,currentUiBuild:uiBuildPath,productChanged:false,privateCandidate:true};
 }});
}
const specialization=join(out,'original-module-path-specialization.json');writeFileSync(specialization,JSON.stringify({pathEdits,currentUiBuild:uiBuildPath,originalTestAssertionsChanged:false,productChanged:false},null,2));artifacts.push(specialization);
await runEngineGate('R16',spec.identity,'ui-json-brand-native','PRIVATE_CURRENT_SOURCE_UI_HOST_AND_STRICT_ORIGINAL_BODIES_NOT_PRODUCT_ACCEPTANCE',cases,[...inputs],()=>[...new Set(artifacts)]);
