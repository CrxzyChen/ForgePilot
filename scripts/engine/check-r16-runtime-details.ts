import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const contract = 'docs/testing/R16-RUNTIME-DETAILS-REUSE.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.source), spec.sha256);
const selected = baseline ? spec.source : 'studio/electron/renderer/Workbench.tsx';
const source = readFileSync(selected, 'utf8');
const branch = source.indexOf("if (activeTab?.kind === 'game')");
const start = source.indexOf('const runtimeProjection =', branch);
const end = source.indexOf('}}</WorkbenchRuntimeView>;', start);
assert(branch > 0 && end > start);
const imports = baseline ? '' : "import {WorkbenchObservationDetails,WorkbenchRuntimeDebug} from './WorkbenchRuntimeDetails.tsx';";
// The entire original Game branch is exercised, including the capture button.
// Only the independently-tested viewport and unrelated error sinks are fixture ports.
const fixture = `import {Play,Eye,Image,Bug} from 'lucide-react';${imports}
const EngineViewport=()=> <div className="fixture-viewport"/>;
const runtimeGameProjection=r=>r.renderSnapshot;
export function RuntimeDetailsFixture({runtime,assetPreviews,busy,workspace,onCapture}) {
const activeSceneProjection=null, onError=()=>{},setRuntimeInputFailure=()=>{},appendConsole=()=>{},setBottomPanel=()=>{},setBottomHeight=()=>{},refreshViewportResources=()=>{};
const guarded=async f=>f();const execute=async(name,args)=>onCapture({name,args,root:workspace.root,session:runtime.sessionId,generation:runtime.generation});
${source.slice(start,end)} }
`;
const base = resolve('artifacts/engine-functional/r16-runtime-details');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
writeFileSync(join(out, 'extracted-game.tsx'), fixture);
const bundle = await build({entryPoints:['scripts/engine/r16-runtime-details-probe.tsx'],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',format:'esm',jsx:'automatic',metafile:true,define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'actual-game-branch',setup(b){
  b.onResolve({filter:/runtime-details-fixture$/},()=>({path:'fixture',namespace:'extracted'}));
  b.onLoad({filter:/.*/,namespace:'extracted'},()=>({contents:fixture,loader:'tsx',resolveDir:resolve('studio/electron/renderer')}));
}}],logLevel:'silent'});
writeFileSync(join(out,'renderer.css'),readFileSync('studio/electron/renderer/styles.css'));
writeFileSync(join(out,'index.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="renderer.css"><style>body{margin:0}.ide-shell-v2{display:block;height:100vh}.game-runtime-editor{height:100vh}.fixture-viewport{height:60px;flex-shrink:0}</style><div id="root"></div><script type="module" src="renderer.js"></script>');
const entry=join(out,'main.mjs');
writeFileSync(entry,`import assert from 'node:assert/strict';import {app,BrowserWindow} from 'electron';import{writeFileSync}from'node:fs';
app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');
void(async()=>{await app.whenReady();const win=new BrowserWindow({width:1600,height:1200,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
const js=c=>win.webContents.executeJavaScript(c);const wait=async c=>{for(let i=0;i<200;i++){if(await js(c))return;await new Promise(r=>setTimeout(r,20));}throw Error('WAIT '+c)};
let result;try{await win.loadFile(${JSON.stringify(join(out,'index.html'))});await wait('!!window.detailsProbe');
const empty=await js('window.detailsProbe.steady(false)');const populated=await js('window.detailsProbe.steady(true)');
const pixels=[];for(const dpr of [1,1.5,2]){win.webContents.setZoomFactor(dpr);await wait('devicePixelRatio==='+dpr);await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');const file='details-'+dpr+'.png';writeFileSync(${JSON.stringify(out)}+'/'+file,(await win.webContents.capturePage()).toPNG());pixels.push({dpr,file,state:await js('window.detailsProbe.state()')});}
const changes=await js('window.detailsProbe.changes()');assert(changes.every(x=>x.pass),JSON.stringify(changes));
await js('window.detailsProbe.prepareInput();void 0');const p=await js('(()=>{const r=document.querySelector(".runtime-observation-card button").getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()');const z=win.webContents.getZoomFactor();for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x:Math.round(p.x*z),y:Math.round(p.y*z),button:'left',clickCount:1});await wait('window.detailsProbe.captures().length===1');
await js('window.detailsProbe.advanceOwner();document.querySelector(".runtime-observation-card button").focus();void 0');for(const type of ['keyDown','char','keyUp'])win.webContents.sendInputEvent({type,keyCode:'Enter'});await wait('window.detailsProbe.captures().length===2');const captures=await js('window.detailsProbe.captures()');assert.deepEqual(captures.map(x=>[x.root,x.session,x.generation,x.args.checkpointId]),[['project-a','session-a',1,'manual-tick-1701'],['project-b','session-b',2,'manual-tick-1802']]);
const disabled=await js('window.detailsProbe.disabled()');assert(disabled);const retirement=await js('window.detailsProbe.retire()');assert(retirement.empty&&retirement.restored);result={status:'PASS',empty,populated,pixels,changes,captures,disabled,retirement,versions:process.versions};
}catch(e){result={status:'FAIL',error:String(e.stack??e)};}writeFileSync(${JSON.stringify(join(out,'result.json'))},JSON.stringify(result,null,2));win.destroy();app.exit(result.status==='PASS'?0:1);})();`);
const electron=createRequire(import.meta.url)('electron') as string;
let result: {empty:{slices:number;filters:number};populated:{slices:number;filters:number};[key:string]:unknown};
await runEngineGate('R16',spec.identity,'runtime-details',baseline?'BASELINE':'ACTUAL_GAME_DETAILS_WORK_NOT_RSS',[
 {id:'original-game-markup-changes-current-capture-input-retirement',async run(){
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(electron,[entry],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
 const timer=setTimeout(()=>child.kill(),90000);const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no)}).finally(()=>clearTimeout(timer));
 writeFileSync(join(out,'process.json'),JSON.stringify({exit,stdout,stderr},null,2));result=JSON.parse(readFileSync(join(out,'result.json'),'utf8'));assert.equal(exit,0,JSON.stringify(result));assert.equal(result.status,'PASS');return {output:out,result};
 }},
 {id:'six-hundred-empty-and-populated-updates-zero-recurring-detail-array-work',run(){assert.deepEqual(result.empty,{updates:600,slices:0,filters:0,sameNodes:true});assert.deepEqual(result.populated,{updates:600,slices:0,filters:0,sameNodes:true});return {empty:result.empty,populated:result.populated};}}
],[contract,spec.source,selected,'scripts/engine/check-r16-runtime-details.ts','studio/electron/renderer/styles.css','package-lock.json',electron,...Object.keys(bundle.metafile!.inputs).filter(p=>!p.startsWith('extracted:'))],()=>readdirSync(out).filter(n=>/[.](json|png|tsx|mjs|js|css)$/.test(n)).map(n=>join(out,n)));
