import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import react from '@vitejs/plugin-react';
import {build} from 'vite';
import {hashFile} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
import {mikktspaceBundlePlugin} from '../mikktspace-bundle-plugin.mjs';

const self=fileURLToPath(import.meta.url);
export async function rendererPhases(out,prepared,overrides,bindings){
 const target=join(prepared.applicationRoot,'dist/electron','r18-renderer-phases-'+out.split(/[\\/]/u).at(-1));
 const edits=[],rendererOverrides=new Map();
 function edit(path,before,after){path=resolve(path);const code=rendererOverrides.get(path)??readFileSync(path,'utf8').replaceAll('\r\n','\n');assert.equal(code.split(before).length,2,before);rendererOverrides.set(path,code.replace(before,after));edits.push({path,before,after});}
 const init='const r18Phases=((globalThis as any).__r18RendererPhases??={ui:[],runtime:[],overflow:0});\nconst r18Record=(kind:"ui"|"runtime",row:any)=>{if(r18Phases[kind].length<4096)r18Phases[kind].push(row);else r18Phases.overflow++;};\n';
 const view='studio/electron/renderer/native-ui-view-v2.ts';
 edit(view,'type Hooks = {',init+'type Hooks = {');
 edit(view,'          const publication = this.#receiver.apply(value);\n          this.#surface!.apply(publication, this.#receiver);','          const start=performance.now();\n          const publication = this.#receiver.apply(value);\n          const received=performance.now();\n          this.#surface!.apply(publication, this.#receiver);\n          r18Record("ui",{token:value.token,sequence:value.sequence,start,received,end:performance.now(),reset:value.reset,updates:value.updates.length});');
 const subscription='studio/workspace/runtime-publication-subscription.ts';
 edit(subscription,'/** A subscription owns its baseline;',init+'/** A subscription owns its baseline;');
 edit(subscription,'    let next: RuntimeSessionSummary;','    const phaseStart=performance.now();\n    let next: RuntimeSessionSummary;');
 edit(subscription,'    previous = next;','    const phaseApplied=performance.now();\n    previous = next;');
 edit(subscription,'    publish(next);','    publish(next);\n    r18Record("runtime",{start:phaseStart,applied:phaseApplied,end:performance.now(),session:next.sessionId,tick:next.tick,sequence:next.sequence,status:next.status});');
 await build({configFile:false,root:resolve('studio/electron/renderer'),base:'./',plugins:[{name:'r18-renderer-phases',enforce:'pre',transform(text,id){const replacement=rendererOverrides.get(resolve(id));if(replacement!==undefined)return{code:replacement,map:null};}},mikktspaceBundlePlugin(),react()],worker:{plugins:()=>[mikktspaceBundlePlugin()]},build:{outDir:target,emptyOutDir:false,target:'chrome142',sourcemap:true}});
 mkdirSync(join(target,'brand'),{recursive:true});for(const name of['forgepilot-icon.svg','forgepilot-512.png','forgepilot.ico'])copyFileSync(resolve('assets/brand',name),join(target,'brand',name));
 const main=resolve('studio/electron/main.ts'),before="const rendererEntry = join(\n  applicationRoot,\n  'dist',\n  'electron',\n  'renderer',\n  'index.html',\n);";
 const code=overrides.get(main)??readFileSync(main,'utf8').replaceAll('\r\n','\n');assert.equal(code.split(before).length,2);
 const after='const rendererEntry = '+JSON.stringify(join(target,'index.html'))+';';overrides.set(main,code.replace(before,after));edits.push({path:main,before,after});
 writeFileSync(join(out,'renderer-edits.json'),JSON.stringify({identity:'r18-renderer-phases/1',originalCases:['P91-02-C1','P91-02-C3'],missingAssertion:'Attribute the dominant consumer-delivery wait to synchronous renderer UI admission/paint or competing runtime publication work.',method:'Current private renderer with bounded4096 UI and4096 runtime duration rows; no changed product behavior, ACK, messages or native helpers. One fixed30second sampled CPU profile accompanies the same workload, bounded to100000samples/64MiB and is diagnostic only.',edits,sources:Object.fromEntries([...rendererOverrides.keys(),main].map(p=>[p,hashFile(p)])),qualification:'NOT_RUN'},null,2)+'\n');
 for(const p of[self,resolve('scripts/engine/prepare-r18-studio-phases.mjs'),...walk(target)])bindings[p]=hashFile(p);
}

if(pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const parent=resolve('scripts/engine/prepare-r18-studio-phases.mjs');let code=readFileSync(parent,'utf8');
 const base=resolve('artifacts/engine-functional/r18-studio-phases');mkdirSync(base,{recursive:true});const folder=mkdtempSync(join(base,'renderer-driver-'));
 const replacements=[
  ["'../mikktspace-bundle-plugin.mjs'",JSON.stringify(pathToFileURL(resolve('scripts/mikktspace-bundle-plugin.mjs')).href)],
  ["import {hashFile,readJson} from './evidence.ts';",'import {hashFile,readJson} from '+JSON.stringify(pathToFileURL(resolve('scripts/engine/evidence.ts')).href)+';'],
  ["'../r10/architecture-inventory.ts'",JSON.stringify(pathToFileURL(resolve('scripts/r10/architecture-inventory.ts')).href)],
  ["const bundleEntry=join(out,'entry.ts');",`await rendererPhases(out,prepared,overrides,originalBindings);\nconst bundleEntry=join(out,'entry.ts');`],
  ["const actorOutput=join(out,'actor.mjs');writeFileSync(actorOutput,actor);",`actorReplace("await delay(30000);", "await cdp.call('Profiler.enable');await cdp.call('Profiler.setSamplingInterval',{interval:1000});await cdp.call('Profiler.start');await delay(30000);const cpu=await cdp.call('Profiler.stop');await cdp.call('Profiler.disable');assert(cpu.profile.samples.length<=100000);const cpuText=JSON.stringify(cpu.profile);assert(Buffer.byteLength(cpuText)<=64*1024*1024);const cpuPath=join(folder,'renderer-cpu.json');writeFileSync(cpuPath,cpuText);artifacts.push(cpuPath);row.rendererCpu={path:cpuPath,sha256:hashFile(cpuPath)};");
actorReplace("await closeProject();row.nativeRetirement=", "const rendererPhases=await evaluate('globalThis.__r18RendererPhases');assert(rendererPhases&&rendererPhases.overflow===0);const rendererPhasePath=join(folder,'renderer-phases.json');writeFileSync(rendererPhasePath,JSON.stringify(rendererPhases));artifacts.push(rendererPhasePath);row.rendererPhases={path:rendererPhasePath,sha256:hashFile(rendererPhasePath)};await closeProject();row.nativeRetirement=");
const actorOutput=join(out,'actor.mjs');writeFileSync(actorOutput,actor);`],
  ["Original renderer and other workers retained; only this actual preview path is current evidence.","Renderer additionally rebuilt with private duration probes; preload and other workers retained; only this actual preview path is current evidence."],
 ];
 for(const[before,after]of replacements){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);}
 code=`import {rendererPhases} from ${JSON.stringify(import.meta.url)};\n`+code;
 const driver=join(folder,'prepare.mjs');writeFileSync(driver,code);writeFileSync(join(folder,'basis.json'),JSON.stringify({parent,sha256:hashFile(parent),driver,driverSha256:hashFile(driver),generator:self,generatorSha256:hashFile(self)},null,2)+'\n');
 execFileSync(process.execPath,[driver,'--worker-detail','--mixed-reuse','--ui-detail'],{stdio:'inherit',windowsHide:true});
}
