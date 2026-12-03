/** Freeze a role-explicit Node startup experiment without a product policy change. */
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import ts from 'typescript';

const old=resolve('artifacts/engine-functional/r16-nursery-cap8-preflight/prepared-k_fwdmb2');
const sha=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'));
const oldSpec=read(join(old,'preparation.json'));
for(const[p,h]of Object.entries(oldSpec.hashes))assert.equal(sha(p),h,p);
assert.equal(read(join(old,'result.json')).status,'FAIL_SYNTHETIC_NATIVE_WORKER_OR_RENDERER_BOUND');
const paths=[
 'studio/runtime-host/native-session-host.ts',
 'studio/capabilities/installed-sdk-test-host.ts',
 'studio/model/model-build-executor.ts',
 'studio/electron/completion-refresh.ts',
 'studio/workspace/workspace-write-lock.ts',
];
const roles=[];
for(const path of paths){
 const text=readFileSync(path,'utf8'),ast=ts.createSourceFile(path,text,ts.ScriptTarget.Latest,true),calls:ts.NewExpression[]=[];
 const constants=new Map<string,ts.Expression>();
 function visit(n:ts.Node){
  if(ts.isVariableDeclaration(n)&&ts.isIdentifier(n.name)&&n.initializer)constants.set(n.name.text,n.initializer);
  if(ts.isNewExpression(n)&&ts.isIdentifier(n.expression)&&n.expression.text==='Worker')calls.push(n);
  ts.forEachChild(n,visit);
 }
 visit(ast);assert.equal(calls.length,1,path);
 const call=calls[0]!,options=call.arguments?.[1];assert(options&&ts.isObjectLiteralExpression(options),path);
 let limits:Record<string,number>={},explicitExecArgv=false;
 for(const p of options.properties){
  assert(ts.isPropertyAssignment(p)&&p.name,'Unexpected Worker option');
  if(p.name.getText(ast)==='execArgv'){assert(ts.isArrayLiteralExpression(p.initializer)&&p.initializer.elements.length===0);explicitExecArgv=true;}
  if(p.name.getText(ast)!=='resourceLimits')continue;
  let expr=p.initializer;
  if(ts.isIdentifier(expr)){const value=constants.get(expr.text);assert(value);expr=value;}
  if(ts.isCallExpression(expr)){assert.equal(expr.expression.getText(ast),'Object.freeze');assert(expr.arguments[0]);expr=expr.arguments[0];}
  assert(ts.isObjectLiteralExpression(expr));
  for(const field of expr.properties){assert(ts.isPropertyAssignment(field)&&ts.isNumericLiteral(field.initializer));limits[field.name.getText(ast)]=Number(field.initializer.text);}
 }
 const pos=ast.getLineAndCharacterOfPosition(call.getStart(ast));
 roles.push({source:resolve(path),sourceSha256:sha(path),line:pos.line+1,resourceLimits:limits,execArgv:explicitExecArgv?[]:null});
}
assert.deepEqual(roles.map(r=>r.resourceLimits),[
 {maxYoungGenerationSizeMb:8,maxOldGenerationSizeMb:512,stackSizeMb:8},
 {maxOldGenerationSizeMb:384,maxYoungGenerationSizeMb:16,stackSizeMb:8},
 {maxOldGenerationSizeMb:256,stackSizeMb:8},{},{},
]);
const parent=resolve('artifacts/engine-functional/r16-node-cap4-role-preflight');mkdirSync(parent,{recursive:true});
const out=mkdtempSync(join(parent,'prepared-'));
let probe=readFileSync(join(old,'probe.mjs'),'utf8');const edits:Array<{before:string;after:string}>=[];
function patch(before:string,after:string){assert.equal(probe.split(before).length,2,before);probe=probe.replace(before,after);edits.push({before,after});}
patch("['default','cap8']","['default','cap4']");
patch("mode==='cap8'","mode==='cap4'");
patch('--max-semi-space-size=8','--max-semi-space-size=4');
const start=probe.indexOf(' result.workerLimits='),end=probe.indexOf(' win=new BrowserWindow',start);assert(start>0&&end>start);
patch(probe.slice(start,end),` result.workerRoles=[];
 for(const role of ${JSON.stringify(roles)}){
  const options={eval:true,resourceLimits:role.resourceLimits,...(role.execArgv===null?{}:{execArgv:role.execArgv})};
  const observation=await new Promise((yes,no)=>{const worker=new Worker(workerCode,options);let value;worker.on('message',v=>value=v);worker.on('error',no);worker.on('exit',code=>code===0&&value?yes({threadExitCode:code,...value}):no(Error('Worker exit '+code)));});
  result.workerRoles.push({...role,observation});
 }
`);
writeFileSync(join(out,'probe.mjs'),probe);
const electron=createRequire(import.meta.url)('electron');
const spec={identity:'r16-node-cap4-role-preflight/1',status:'FROZEN_BEFORE_ACTORS',out,order:['default','cap4'],flag:'--max-semi-space-size=4',
 probe:join(out,'probe.mjs'),probeSha256:sha(join(out,'probe.mjs')),runner:resolve('scripts/engine/run-r16-node-cap4-role-preflight.mjs'),
 electron,electronSha256:sha(electron),priorFailedCap8:join(old,'result.json'),priorFailedCap8Sha256:sha(join(old,'result.json')),
 roles,edits,oldProbe:join(old,'probe.mjs'),oldProbeSha256:sha(join(old,'probe.mjs')),
 work:{independentParents:2,roundsPerRole:64,workerRolesPerParent:5,mainRolesPerParent:1,blankRendererRolesPerParent:1,gameCycles:0},
 hypothesis:'cap4 means an observed8MiB total new_space in this runtime, matching the native8MiB-limited Worker while separating Main from its observed16MiB default. Other Node Workers can still change. This differs from the historical cap4 experiment that also constrained the renderer and from rejected cap8 that enlarged native Worker.',
 primaryScreen:{mainMaximumBytes:8*1048576,mainSeparationRequired:true,nativeWorkerMaximumBytes:8*1048576,nativeWorkerMatchesDefault:true,rendererMatchesDefault:true},
 otherWorkerPolicy:'All five source configuration cases are reported. Changes must remain explicit; this screen does not authorize policy adoption, claim main-only isolation, or qualify their actual workload throughput.',
 admission:'Both actors and all64rounds/7roles must terminate successfully. Recompute every maximum independently. Screen only Main difference/native Worker bound/renderer switch removal; preserve all other Worker differences and failures. No favorable replay.',
 productChanged:false,productConfigurationAdopted:false,qualification:'NOT_RUN',formalAdmission:false,
 scope:'Synthetic same churn under five exact current-source Worker options,not actual runtime/SDK/model/completion/lock task executions. No tracing,forcedGC,heap sampling,current Studio RSS/root-cause or all-worker-workload admission.',
 priorRecord:resolve('artifacts/engine-functional/r16-current-release-player-source/prepared-rYH8yO/sdk-window-v2/record-a882b7ee/record.json')};
const hashes:Record<string,string>={};
for(const p of [...paths,process.argv[1]!,spec.runner,spec.oldProbe,spec.priorFailedCap8,spec.probe,spec.electron,spec.priorRecord])hashes[resolve(p)]=sha(p);
writeFileSync(join(out,'contract.json'),JSON.stringify({...spec,hashes},null,2)+'\n');
console.log(JSON.stringify({out,status:spec.status,sourceWorkerCases:roles.length,actors:2,productChanged:false}));
