import assert from 'node:assert/strict';
import {cpSync,copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import {mikktspaceBundlePlugin} from '../mikktspace-bundle-plugin.mjs';
import {readJson,hashFile} from './evidence.ts';

const priorPath=resolve('artifacts/engine-functional/r18-studio-collector-parity/transport-94zes21f/prepared.json'),prior=readJson(priorPath);
for(const [p,h]of Object.entries({...prior.sourceHashes,...prior.artifactHashes}))assert.equal(hashFile(p),h,p);
const contract=resolve('docs/testing/R18-STUDIO-COLLECTOR-COST-v1.json');
const base=resolve('artifacts/engine-functional/r18-studio-collector-cost');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app');cpSync(prior.app,app,{recursive:true});
const sourceHashes={...prior.sourceHashes,[priorPath]:hashFile(priorPath),[contract]:hashFile(contract),[resolve(process.argv[1])]:hashFile(process.argv[1])};
const main=resolve('studio/electron/main.ts'),control=resolve('studio/workspace/runtime-control-service.ts');
const renderer=resolve('studio/electron/renderer/main.tsx'),viewport=resolve('studio/electron/renderer/EngineViewport.tsx');
const common=resolve('scripts/engine/r18-common-draw-cost.ts').replaceAll('\\','/'),edits=[];
const transforms=new Map([
 [main,[['  workspace = new StudioCommandRegistry({\n    projectRoot,','  workspace = new StudioCommandRegistry({\n    ...(process.env.R18_COLLECT === "1" ? {nativeCommitCollection: {version:"studio-commit-collection/1" as const, retired(report:unknown) {(globalThis as any).__r18CommitFinal(report);}}}:{}),\n    projectRoot,']]],
 [control,[['    this.#duration = performance.now() - started;','    this.#duration = performance.now() - started;\n    (globalThis as any).__r18AdvanceRecord({first,count,tick:session.tick,durationMs:this.#duration,generation,session:session.identity?.session});']]],
 [viewport,[
  ['      const drawObservation = beginViewportDrawObservation(webGlCanvas, snapshot);','      const commonCost = beginCommonDrawCost(webGlCanvas, snapshot);\n      const drawObservation = beginViewportDrawObservation(webGlCanvas, snapshot);'],
  ['if (!context) { drawObservation?.failed(); return; }','if (!context) { drawObservation?.failed(); commonCost?.failed(); return; }'],
  ['          drawObservation?.success(snapshot, true);','          drawObservation?.success(snapshot, true);\n          commonCost?.success(snapshot, true);'],
  ['            drawObservation?.pending();','            drawObservation?.pending();\n            commonCost?.pending();'],
  ['          version: canvasFrameVersion, width, height, ratio,\n        };\n      } catch (error) {\n        drawObservation?.failed();','          version: canvasFrameVersion, width, height, ratio,\n        };\n        commonCost?.success(drawnSnapshot);\n      } catch (error) {\n        drawObservation?.failed();\n        commonCost?.failed();'],
 ]],
]);
const extra=`\nimport {observeViewportDraws} from './viewport-draw-observation.ts';
import {startCommonDrawCost,commonDrawCostStatus,commonDrawCostReport} from ${JSON.stringify(common)};
Object.assign(window,{
 __r18CostStart:(selected:boolean,target:number)=>{const canvas=document.querySelector<HTMLCanvasElement>('.game-runtime-editor .engine-viewport-webgl');if(!canvas)throw Error('NO_GAME_CANVAS');startCommonDrawCost(canvas,target);if(selected)Object.assign(window,{__r18Draws:observeViewportDraws(canvas,target)});return true;},
 __r18CostStatus:commonDrawCostStatus,__r18CostReport:commonDrawCostReport,
 __r18CanvasIdentity:()=>{const c=document.querySelector<HTMLCanvasElement>('.game-runtime-editor .engine-viewport-webgl');if(!c)throw Error('NO_GAME_CANVAS');const gl=c.getContext('webgl2')??c.getContext('webgl');if(!gl)throw Error('NO_GL');const e=gl.getExtension('WEBGL_debug_renderer_info');return{width:c.width,height:c.height,rect:c.getBoundingClientRect().toJSON(),dpr:devicePixelRatio,vendor:gl.getParameter(gl.VENDOR),renderer:gl.getParameter(gl.RENDERER),unmaskedVendor:e?gl.getParameter(e.UNMASKED_VENDOR_WEBGL):null,unmaskedRenderer:e?gl.getParameter(e.UNMASKED_RENDERER_WEBGL):null};}
});\n`;
function plugin(){return{name:'private-common-collector-cost',enforce:'pre',transform(code,id){
 const p=resolve(id.split('?')[0]);if(!id.includes('?')){try{sourceHashes[p]=hashFile(p);}catch{assert(p.includes('\0')||p.includes('virtual:'),p);}}
 let changed=false,text=code.replaceAll('\r\n','\n');for(const [before,after]of transforms.get(p)??[]){assert.equal(text.split(before).length,2,p+': '+before);text=text.replace(before,after);edits.push({path:p,before,after});changed=true;}
 if(p===viewport){const prefix=`import {beginCommonDrawCost} from ${JSON.stringify(common)};\n`;text=prefix+text;edits.push({path:p,prefix});changed=true;}
 if(p===renderer){text+=extra;edits.push({path:p,append:extra});changed=true;}
 if(changed)return text;
}};}
await build({configFile:false,plugins:[plugin(),mikktspaceBundlePlugin()],logLevel:'warn',build:{outDir:join(app,'dist/electron/main'),emptyOutDir:true,target:'node22',sourcemap:true,lib:{entry:main,formats:['es'],fileName:()=>'main.js'},rolldownOptions:{external:id=>id==='electron'||id==='typescript'||id.startsWith('node:')}}});
await build({configFile:false,root:resolve('studio/electron/renderer'),base:'./',plugins:[plugin(),mikktspaceBundlePlugin(),react()],worker:{plugins:()=>[mikktspaceBundlePlugin()]},logLevel:'warn',build:{outDir:join(app,'dist/electron/renderer'),emptyOutDir:true,target:'chrome142',sourcemap:true}});
mkdirSync(join(app,'dist/electron/renderer/brand'),{recursive:true});for(const name of ['forgepilot-icon.svg','forgepilot-512.png','forgepilot.ico']){const p=resolve('assets/brand',name);sourceHashes[p]=hashFile(p);copyFileSync(p,join(app,'dist/electron/renderer/brand',name));}
const originalWrapper=resolve('artifacts/engine-functional/r18-studio-continuous-collection/prepared-rpIur2/main.mjs');sourceHashes[originalWrapper]=hashFile(originalWrapper);
let entry=readFileSync(originalWrapper,'utf8');
const oldMain=join(readJson('artifacts/engine-functional/r18-studio-continuous-collection/prepared-rpIur2/prepared.json').app,'dist/electron/main/main.js');
assert(entry.includes(JSON.stringify(oldMain)));entry=entry.replace(JSON.stringify(oldMain),JSON.stringify(join(app,'dist/electron/main/main.js')));
entry=entry.replace('let finalCount=0;',`let finalCount=0;writeFileSync(process.env.R18_LEDGER,JSON.stringify({finalCount:0,report:null}));const advances={status:'COMPLETE',rows:[]};globalThis.__r18AdvanceRecord=row=>{if(advances.rows.length>=43200){advances.status='TRUNCATED';return;}advances.rows.push(row);};app.on('before-quit',()=>writeFileSync(process.env.R18_ADVANCES,JSON.stringify(advances)));app.whenReady().then(async()=>{try{writeFileSync(process.env.R18_GPU,JSON.stringify({status:'MEASURED',info:await app.getGPUInfo('complete'),features:app.getGPUFeatureStatus(),versions:process.versions}));}catch(e){writeFileSync(process.env.R18_GPU,JSON.stringify({status:'FAIL',error:String(e)}));}});`);
const wrapper=join(out,'main.mjs');writeFileSync(wrapper,entry);
const projects={};for(const [id,item]of Object.entries(prior.projects)){const project=join(out,'projects',id);for(const [name,h]of Object.entries(item.projectHashes)){const from=join(item.project,name),to=join(project,name);assert.equal(hashFile(from),h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);sourceHashes[from]=h;}projects[id]={project,projectHashes:item.projectHashes};}
const files=readdirSync(app,{recursive:true,withFileTypes:true}).filter(x=>x.isFile()).map(x=>join(x.parentPath,x.name));
writeFileSync(join(out,'prepared.json'),JSON.stringify({identity:'r18-studio-collector-cost-prepared/1',out,app,entry:wrapper,electron:prior.electron,seed:prior.seed,runtime:prior.runtime,sourceHashes,artifactHashes:Object.fromEntries([...files,wrapper].map(p=>[p,hashFile(p)])),projects,edits,qualification:'NOT_RUN',formalAdmission:false},null,2));console.log(JSON.stringify({prepared:join(out,'prepared.json')}));
