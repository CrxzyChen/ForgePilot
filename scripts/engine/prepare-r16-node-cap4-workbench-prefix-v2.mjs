/** Freeze a current-source real Workbench functional prefix, not RSS qualification. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,readdirSync,mkdirSync,mkdtempSync,cpSync,existsSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const root=resolve('.'),read=p=>JSON.parse(readFileSync(p,'utf8')),sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const role=resolve(process.argv[2]),tasks=resolve(process.argv[3]);
const roleAudit=read(join(role,'audit-result.json')),taskAudit=read(join(tasks,'audit-result.json'));
assert.equal(roleAudit.status,'PASS_ROLE_EXPLICIT_SYNTHETIC_SCREEN_ONLY');assert.equal(taskAudit.status,'PASS_NODE_CLI_EIGHT_ORIGINAL_TASK_PARENTS_ONLY');
for(const audit of [roleAudit,taskAudit])for(const[p,h]of Object.entries(audit.hashes))assert.equal(sha(p),h,p);
const old=resolve('artifacts/engine-functional/r16-host-snapshot-header/prepared-ij91pf73/workbench-v2');
const oldSpec=read(join(old,'contract.json')),prior=read(join(old,'workbench-result.json'));assert.equal(prior.status,'PASS');assert.equal(prior.cycles,3);
const app=oldSpec.app,sourceBindings={},mapped=new Set(),normalized=s=>s.replaceAll('\r\n','\n');
const files=dir=>readdirSync(dir,{recursive:true,withFileTypes:true}).filter(d=>d.isFile()).map(d=>join(d.parentPath,d.name));
for(const path of files(oldSpec.buildRoot).filter(p=>p.endsWith('.map'))){
 const map=read(path);
 for(let i=0;i<map.sources.length;i++){
  const raw=map.sources[i],absolute=raw.startsWith('file:')?fileURLToPath(raw):resolve(dirname(path),raw);
  if(!absolute.toLowerCase().startsWith(root.toLowerCase()+'\\'))continue;
  if(absolute.toLowerCase().includes('\\node_modules\\')||absolute.toLowerCase().includes('\\artifacts\\'))continue;
  assert(existsSync(absolute),absolute);assert.equal(normalized(map.sourcesContent[i]),normalized(readFileSync(absolute,'utf8')),absolute);
  mapped.add(absolute);sourceBindings[absolute]=sha(absolute);
 }
}
assert(mapped.size>=705,'CURRENT_SOURCE_MAP_MODULE_COVERAGE');
const parent=resolve('artifacts/engine-functional/r16-node-cap4-workbench-prefix');mkdirSync(parent,{recursive:true});const out=mkdtempSync(join(parent,'prepared-'));
const project=join(out,'project');cpSync(oldSpec.sourceProject,project,{recursive:true});
const before=readFileSync(oldSpec.probe,'utf8');let text=before;const edits=[];
function patch(a,b){assert.equal(text.split(a).length,2,a);text=text.replace(a,()=>b);edits.push({before:a,after:b});}
patch(text.split('\n').find(l=>l.startsWith('const out=')),`const out=${JSON.stringify(out)},root=${JSON.stringify(project)},appRoot=${JSON.stringify(app)};`);
patch("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';import {getHeapSpaceStatistics} from 'node:v8';");
const anchor="const write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,2));";
patch(anchor,anchor+"\nconst startup=app.commandLine.getSwitchValue('js-flags');assert.equal(startup,'--max-semi-space-size=4');app.commandLine.removeSwitch('js-flags');write('cap4-startup',{pid:process.pid,startup,rendererSwitch:app.commandLine.getSwitchValue('js-flags'),versions:process.versions,mainOnlyClaim:false});");
patch("write('cycle-'+cycle,sample);console.log", "write('cycle-'+cycle,sample);write('main-spaces-'+cycle,{cycle,pid:process.pid,spaces:getHeapSpaceStatistics(),memory:process.memoryUsage(),forcedGc:false,sampling:false});console.log");
patch('private-scalar-header-three-original-full-Workbench-cycles','current-source-cap4-three-original-full-Workbench-cycles');
const scope="scope:'Mixed UI200/audio32 actual complete Workbench lifecycle.";
patch(scope,"scope:'CAP4 FUNCTIONAL PREFIX ONLY;natural per-cycle main space reads follow original OS reads. Not memory qualification or a default/candidate causal comparison. Mixed UI200/audio32 actual complete Workbench lifecycle.");
const probe=join(out,'probe.mjs');writeFileSync(probe,text);
const binding=read('artifacts/engine-functional/r16-current-release-player-source/prepared-rYH8yO/build-binding.json');
const hashes={...binding.sourceHashes,...sourceBindings};
const electron=createRequire(import.meta.url)('electron');
const runtimeResources=[... ["game-runtime","ui-runtime-v2","studio-host-clock","kernelctl","ai-game-player"].map(n=>join(app,"target/debug",n+".exe")),join(app,"third-party/ai-game-sans-sc/AIGameSansSC.ttf"),join(app,"third-party/noto-sans-sc/NotoSansSC.ttf"),resolve("scripts/engine/owned-process-tree.py")];
for(const p of [fileURLToPath(import.meta.url),resolve('scripts/engine/run-r16-node-cap4-workbench-prefix.py'),oldSpec.probe,join(old,'contract.json'),join(old,'workbench-result.json'),join(role,'audit-result.json'),join(tasks,'audit-result.json'),probe,electron,...files(oldSpec.buildRoot),...files(join(app,"assets")),...files(join(app,"schemas")),...files(join(app,"templates")),...runtimeResources,...files(project),resolve("artifacts/engine-functional/r16-node-cap4-workbench-prefix/prepared-N5htLP/preparation-aborted.json")])hashes[p]=sha(p);
for(const[p,h]of Object.entries(hashes))assert.equal(sha(p),h,p);
const spec={identity:'r16-current-source-cap4-workbench-prefix/1',status:'FROZEN_BEFORE_STUDIO_ACTOR',out,app,buildRoot:oldSpec.buildRoot,probe,electron,flag:'--js-flags=--max-semi-space-size=4',
 oldProbe:oldSpec.probe,oldProbeSha256:sha(oldSpec.probe),sourceProject:oldSpec.sourceProject,project,edits,hashes,currentMappedModules:mapped.size,
 work:{cycles:3,distinctFramesPerCycle:120,voices:32,dpis:[1,1.5,2],originalPerCycleAssertionsChanged:false},
 admission:'One ordinary real Workbench parent. All three original complete cycles,120distinct captures/cycle,32voices,liveDPI transitions,OS bounds and retirement assertions must pass. Startup flag removed before renderer init; observed Main new_space<=8MiB required for a later memory hypothesis. Failure preserved,no replay.',
 limits:'Functional prefix only. Original first-warm RSS samples retained but do not qualify steady16MiB/fixed9+30x3 memory. NodeCLI task smoke remains a separate runtime/version; actual Electron SDK/model/completion/lock throughput and per-Worker heap sizing remain NOT_RUN. No main-only or root-cause claim.',
 productChanged:false,productConfigurationAdopted:false,qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'contract.json'),JSON.stringify(spec,null,2)+'\n');
console.log(JSON.stringify({out,status:spec.status,currentMappedModules:mapped.size,inputs:Object.keys(hashes).length,actors:1,cycles:3}));
