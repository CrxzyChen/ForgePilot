import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {hashFile,runEngineGate} from './evidence.ts';
const baseline=process.argv.includes('--baseline');
const contract='docs/testing/R16-RUNTIME-RESOURCE-PATHS.json';const spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(hashFile(spec.source),spec.sha256);
const base=resolve('artifacts/engine-functional/r16-runtime-resource-paths');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const bundle=await build({entryPoints:['scripts/engine/r16-runtime-resource-paths-probe.tsx'],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',format:'esm',jsx:'automatic',metafile:true,define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'scoped-effects-ports',setup(b){
 if(baseline){b.onResolve({filter:/WorkbenchRuntimeEffects\.tsx$/},()=>({path:'original-effects',namespace:'original'}));b.onLoad({filter:/.*/,namespace:'original'},()=>({contents:readFileSync(spec.source,'utf8'),loader:'tsx',resolveDir:resolve('studio/electron/renderer')}));}
 b.onResolve({filter:/use-native-studio-audio\.ts$/},()=>({path:'native-audio-port',namespace:'port'}));
 b.onResolve({filter:/workbench-legacy-audio\.ts$/},()=>({path:'legacy-audio-port',namespace:'port'}));
 b.onLoad({filter:/.*/,namespace:'port'},a=>({contents:a.path==='native-audio-port'?'export function useNativeStudioAudio(){}':'export class WorkbenchLegacyAudio {setBuses(){} update(){}}',loader:'ts'}));
}}],logLevel:'silent'});
writeFileSync(join(out,'index.html'),'<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module" src="renderer.js"></script>');
const entry=join(out,'main.mjs');writeFileSync(entry,`import{app,BrowserWindow}from'electron';import{writeFileSync}from'node:fs';app.setPath('userData',${JSON.stringify(join(out,'user-data'))});void(async()=>{await app.whenReady();const win=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});let result;try{await win.loadFile(${JSON.stringify(join(out,'index.html'))});result=await win.webContents.executeJavaScript('window.resourceProbe.run()');}catch(e){result={error:String(e.stack??e)};}writeFileSync(${JSON.stringify(join(out,'result.json'))},JSON.stringify(result,null,2));win.destroy();app.exit(result.error?1:0);})();`);
const electron=createRequire(import.meta.url)('electron') as string;
let result:{steady:{updates:number;resourceIterations:number;additionalRequests:number};checks:Array<{id:string;pass:boolean}>;retired:boolean;errors:unknown[]};
await runEngineGate('R16',spec.identity,'runtime-resource-paths',baseline?'BASELINE':'ACTUAL_EFFECT_RESOURCE_SELECTION_NOT_RSS',[
 {id:'resource-replacement-mutable-fallback-audio-model-filter-and-async-preview',async run(){const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;const child=spawn(electron,[entry],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);const timer=setTimeout(()=>child.kill(),60000);const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no)}).finally(()=>clearTimeout(timer));writeFileSync(join(out,'process.json'),JSON.stringify({exit,stdout,stderr},null,2));result=JSON.parse(readFileSync(join(out,'result.json'),'utf8'));assert.equal(exit,0,JSON.stringify(result));assert.equal(result.checks.length,7);assert(result.checks.every(c=>c.pass),JSON.stringify(result));assert(result.retired);assert.deepEqual(result.errors,[]);return{output:out,result};}},
 {id:'600unchanged-immutable-resource-ticks-zero-enumeration',run(){assert.deepEqual(result.steady,{updates:600,resourceIterations:0,additionalRequests:0});return result.steady;}}
],[contract,'docs/testing/R16-RUNTIME-RESOURCE-PATHS-RETRY.json','docs/testing/R16-RUNTIME-RESOURCE-PATHS-MUTABLE-AUDIO.json',spec.source,'scripts/engine/check-r16-runtime-resource-paths.ts',electron,'package-lock.json',...Object.keys(bundle.metafile!.inputs).filter(p=>!p.startsWith('port:')&&!p.startsWith('original:'))],()=>readdirSync(out).filter(n=>/[.](json|mjs|js|html)$/.test(n)).map(n=>join(out,n)));
