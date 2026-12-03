import assert from 'node:assert/strict';
import {copyFileSync,cpSync,mkdirSync,mkdtempSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import {mikktspaceBundlePlugin} from '../mikktspace-bundle-plugin.mjs';
import {readJson,hashFile} from './evidence.ts';

const contract=resolve('docs/testing/R18-STUDIO-CONTINUOUS-COLLECTION-v1.json');
const profile=readJson('docs/testing/R18-WORKBENCH-LONG-RUN-v1.json');
for(const ref of [profile.preparedDelivery,profile.sourceJourney])assert.equal(hashFile(ref.path),ref.sha256);
const old=readJson(profile.preparedDelivery.path),seeds=readJson(profile.sourceJourney.path);
const base=resolve('artifacts/engine-functional/r18-studio-continuous-collection');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app'),project=join(out,'project');
const inputs=new Set([process.argv[1],contract,profile.preparedDelivery.path,profile.sourceJourney.path,'package-lock.json']);
// Immutable old distribution assets are copied; source applicability is only
// claimed for the four freshly built paths actually exercised below.
for(const [p,h]of Object.entries(old.hashes))assert.equal(hashFile(p),h,p);
cpSync(old.applicationRoot,app,{recursive:true});
const seed=seeds.find(s=>s.id==='2d');assert.equal(seed.status,'PASS');
for(const [p,h]of Object.entries(seed.completedSource)){const from=join(seed.root,p),to=join(project,p);assert.equal(hashFile(from),h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);inputs.add(from);}
const binding=resolve('artifacts/engine-functional/r18-controller-field-schema/admission-1xkiniva/reviewed-build-binding.json');
const runtime=readJson(binding).executables.find(e=>e.name==='game-runtime');assert.equal(hashFile(runtime.path),runtime.sha256);inputs.add(binding);inputs.add(runtime.path);
copyFileSync(runtime.path,join(app,'target/debug/game-runtime.exe'));
const ui=resolve('target/debug/ui-runtime-v2.exe');inputs.add(ui);copyFileSync(ui,join(app,'target/debug/ui-runtime-v2.exe'));
const main=resolve('studio/electron/main.ts'),renderer=resolve('studio/electron/renderer/main.tsx');
const edits=[];
const mainBefore='  workspace = new StudioCommandRegistry({\n    projectRoot,';
const mainAfter='  workspace = new StudioCommandRegistry({\n    nativeCommitCollection: {version:"studio-commit-collection/1", retired(report) {\n      const sink = (globalThis as unknown as {__r18CommitFinal:(value:unknown)=>void}).__r18CommitFinal;\n      sink(report);\n    }},\n    projectRoot,';
const renderExtra='\nimport {observeViewportDraws} from "./viewport-draw-observation.ts";\nObject.assign(window,{__r18BeginDraws:()=>{const canvas=document.querySelector<HTMLCanvasElement>(".game-runtime-editor .engine-viewport-webgl");if(!canvas)throw Error("NO_GAME_CANVAS");const observer=observeViewportDraws(canvas);Object.assign(window,{__r18Draws:observer});return true;}});\n';
function observerPlugin(){return{name:'private-continuous-selection',enforce:'pre',transform(code,id){
 const p=resolve(id.split('?')[0]);if(!id.includes('?'))inputs.add(p);
 if(p===main){const normalized=code.replaceAll('\r\n','\n');assert.equal(normalized.split(mainBefore).length,2);edits.push({path:p,before:mainBefore,after:mainAfter});return normalized.replace(mainBefore,mainAfter);}
 if(p===renderer){edits.push({path:p,append:renderExtra});return code+renderExtra;}
}};}
for(const [entry,folder,file,format]of [
 ['studio/workspace/runtime-session-worker.ts','native-session-worker','worker.js','es'],
 ['studio/electron/preload.ts','preload','preload.cjs','cjs'],
 ['studio/electron/main.ts','main','main.js','es'],
])await build({configFile:false,plugins:[observerPlugin(),mikktspaceBundlePlugin()],logLevel:'warn',build:{outDir:join(app,'dist/electron',folder),emptyOutDir:true,target:'node22',sourcemap:true,lib:{entry:resolve(entry),formats:[format],fileName:()=>file},rolldownOptions:{external:id=>id==='electron'||id==='typescript'||id.startsWith('node:')}}});
await build({configFile:false,root:resolve('studio/electron/renderer'),base:'./',plugins:[observerPlugin(),mikktspaceBundlePlugin(),react()],worker:{plugins:()=>[mikktspaceBundlePlugin()]},logLevel:'warn',build:{outDir:join(app,'dist/electron/renderer'),emptyOutDir:true,target:'chrome142',sourcemap:true}});
mkdirSync(join(app,'dist/electron/renderer/brand'),{recursive:true});for(const name of ['forgepilot-icon.svg','forgepilot-512.png','forgepilot.ico']){const p=resolve('assets/brand',name);inputs.add(p);copyFileSync(p,join(app,'dist/electron/renderer/brand',name));}
const wrapper=join(out,'main.mjs');
writeFileSync(wrapper,`import {app,screen} from 'electron';import {writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';let finalCount=0;globalThis.__r18CommitFinal=value=>{finalCount++;writeFileSync(process.env.R18_LEDGER,JSON.stringify({finalCount,report:value??null}));};app.on('browser-window-created',(_e,w)=>{w.once('ready-to-show',()=>{const d=screen.getAllDisplays().find(d=>d.scaleFactor===1&&d.workArea.width>=1300&&d.workArea.height>=740);if(!d){app.quit();return;}w.setPosition(d.workArea.x+10,d.workArea.y+10);w.setContentSize(1280,720);w.showInactive();writeFileSync(process.env.R18_GEOMETRY,JSON.stringify({scaleFactor:d.scaleFactor,content:w.getContentBounds()}));});});await import(pathToFileURL(${JSON.stringify(join(app,'dist/electron/main/main.js'))}).href);`);
const sourceHashes={};for(const p of inputs){try{sourceHashes[p]=hashFile(p);}catch{assert(p.includes('\0')||p.includes('virtual:'),p);}}
const files=readdirSync(app,{recursive:true,withFileTypes:true}).filter(x=>x.isFile()).map(x=>join(x.parentPath,x.name));
const record={identity:'r18-studio-continuous-prepared/1',out,app,project,entry:wrapper,electron:old.runtimeExecutable,seed:profile.seed,sourceHashes,projectHashes:seed.completedSource,edits,artifactHashes:Object.fromEntries([...files,wrapper].map(p=>[p,hashFile(p)])),runtime,qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'prepared.json'),JSON.stringify(record,null,2));console.log(JSON.stringify({prepared:join(out,'prepared.json')}));
