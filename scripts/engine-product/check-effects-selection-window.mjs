/** Actual React component and original resource recovery probe, with render counts. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,readdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {build} from 'esbuild';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const frozen=process.argv.includes('--frozen'),contract=resolve('docs/development/contracts/N08-EFFECTS-SELECTION.json');
const spec=JSON.parse(readFileSync(contract,'utf8')),original=spec.sources[0];assert.equal(hashFile(original.snapshot),original.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/effects-selection-window-'));
const probe=resolve('scripts/engine/r16-runtime-resource-paths-probe.tsx');let code=readFileSync(probe,'utf8');
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);}
replace('const before=requests.length;for(let i=0;i<600;i++)publish();','const renderBefore=(globalThis as any).__effectsRenders??0;const before=requests.length;for(let i=0;i<600;i++)publish();');
replace(' const checks:Array<{id:string;pass:boolean}>=[];',` const stableRenders=((globalThis as any).__effectsRenders??0)-renderBefore;
 measured=resources;calls=0;const emptyBefore=(globalThis as any).__effectsRenders??0,requestsBefore=requests.length;
 for(let i=0;i<600;i++){events=[];publish();}measured=undefined;
 const emptyEvents={updates:600,renders:((globalThis as any).__effectsRenders??0)-emptyBefore,resourceIterations:calls,additionalRequests:requests.length-requestsBefore};
 const checks:Array<{id:string;pass:boolean}>=[];`);
replace('return{steady,checks,requests,previewPaths:', 'return{steady,stableRenders,emptyEvents,checks,requests,previewPaths:');
const entry=join(out,'probe.tsx');writeFileSync(entry,code);
const source=frozen?original.snapshot:original.path;let component=readFileSync(source,'utf8');
assert.equal(component.split('}) {').length,2);component=component.replace('}) {','}) {\n  (globalThis as any).__effectsRenders=((globalThis as any).__effectsRenders??0)+1;');
const bundle=await build({stdin:{contents:code,resolveDir:dirname(probe),sourcefile:probe,loader:'tsx'},outfile:join(out,'renderer.js'),bundle:true,platform:'browser',format:'esm',jsx:'automatic',metafile:true,define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent',plugins:[{name:'effects-count-and-existing-audio-stubs',setup(b){
  b.onLoad({filter:/WorkbenchRuntimeEffects\.tsx$/},()=>({contents:component,loader:'tsx',resolveDir:dirname(original.path)}));
  b.onResolve({filter:/use-native-studio-audio\.ts$/},()=>({path:'native-audio-port',namespace:'port'}));
  b.onResolve({filter:/workbench-legacy-audio\.ts$/},()=>({path:'legacy-audio-port',namespace:'port'}));
  b.onLoad({filter:/.*/,namespace:'port'},a=>({contents:a.path==='native-audio-port'?'export function useNativeStudioAudio(){}':'export class WorkbenchLegacyAudio {setBuses(){} update(){}}',loader:'ts'}));
}}]});
writeFileSync(join(out,'index.html'),'<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module" src="renderer.js"></script>');
const main=join(out,'main.mjs');writeFileSync(main,`import{app,BrowserWindow}from'electron';import{writeFileSync}from'node:fs';app.setPath('userData',${JSON.stringify(join(out,'user-data'))});void(async()=>{await app.whenReady();const win=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});let result;try{await win.loadFile(${JSON.stringify(join(out,'index.html'))});result=await win.webContents.executeJavaScript('window.resourceProbe.run()');}catch(e){result={error:String(e.stack??e)};}writeFileSync(${JSON.stringify(join(out,'probe.json'))},JSON.stringify(result,null,2));win.destroy();app.exit(result.error?1:0);})();`);
let result;
const electron=resolve('node_modules/electron/dist/electron.exe');
await runEngineGate('N08','engine-product-development/1','effects-selection-window',frozen?'FROZEN_CURRENT_EFFECTS_1200_PUBLICATION_BASELINE':'SELECTED_EFFECTS_1200_PUBLICATIONS_AND_ORIGINAL_RECOVERY',[
  {id:'actual-react-resource-replacement-mutable-audio-preview-recovery',async run(){
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;const child=spawn(electron,[main],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
    const timer=setTimeout(()=>child.kill(),60000);const exit=await new Promise((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));
    writeFileSync(join(out,'process.json'),JSON.stringify({exit,stdout,stderr},null,2));result=JSON.parse(readFileSync(join(out,'probe.json'),'utf8'));
    assert.equal(exit,0,JSON.stringify(result));assert.equal(result.checks.length,7);assert(result.checks.every(c=>c.pass),JSON.stringify(result));assert(result.retired);assert.deepEqual(result.errors,[]);return{out,checks:result.checks,retired:result.retired};
  }},
  {id:'steady-and-fresh-empty-audio-publication-work',run(){
    assert.deepEqual(result.steady,{updates:600,resourceIterations:0,additionalRequests:0});
    assert.equal(result.stableRenders,frozen?600:0);
    assert.deepEqual(result.emptyEvents,{updates:600,renders:frozen?600:0,resourceIterations:frozen?600:0,additionalRequests:0});
    return{steady:result.steady,stableRenders:result.stableRenders,emptyEvents:result.emptyEvents};
  }},
],[contract,source,original.snapshot,probe,import.meta.filename,electron,'package-lock.json',...Object.keys(bundle.metafile.inputs).filter(p=>!p.startsWith('port:'))],()=>readdirSync(out).filter(n=>/\.(json|mjs|js|html|tsx)$/.test(n)).map(n=>join(out,n)));
