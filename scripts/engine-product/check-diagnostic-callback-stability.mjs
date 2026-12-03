/** Extract the actual game branch; exercise its real React store and diagnostic panel. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,readdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {build} from 'esbuild';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-DIAGNOSTIC-CALLBACK-STABILITY.json'),spec=JSON.parse(readFileSync(contract,'utf8')),original=spec.sources[0];
assert.equal(hashFile(original.snapshot),original.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/diagnostic-callback-check-')),inputs=new Set([contract,original.path,original.snapshot,import.meta.filename]),files=[];
for(const arm of ['original','candidate']){
 const source=readFileSync(arm==='original'?original.snapshot:original.path,'utf8');
 const lo=source.indexOf('      const openDiagnosticResource ='),end='      }}</WorkbenchRuntimeView>;';
 assert(lo>0&&source.indexOf('      const openDiagnosticResource =',lo+1)===-1);const hi=source.indexOf(end,lo);assert(hi>lo);
 const branch=source.slice(lo,hi+end.length);
 const code=String.raw`
import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {WorkbenchRuntimeView} from './WorkbenchRuntimeView.tsx';import {createWorkbenchRuntimeStore} from './workbench-runtime-store.ts';import {PlayerDiagnosticPanel} from './PlayerDiagnosticPanel.tsx';
const runtimePreviewExpanded=true,busy=false,activeSceneProjection=null,assetPreviews={};
const noop=()=>{},Play=()=>null,Eye=()=>null,Minimize2=()=>null,Maximize2=()=>null,EngineViewport=()=>null,WorkbenchObservationDetails=()=>null,WorkbenchRuntimeDebug=()=>null;
const runtimeGameProjection=()=>null,setRuntimePreviewExpanded=noop,refreshViewportResources=noop,setRuntimeInputFailure=noop,appendConsole=noop,setBottomPanel=noop,setBottomHeight=noop,guarded=noop,execute=noop;
const frameUploadCache=undefined,controllerUploadCache=undefined,staticUploadCache=undefined,meshUploadCache=undefined,openAnimationUploadResource=noop,openFrameImageResource=noop,openControllerUploadResource=noop;
const opened:any[]=[],staticOpened:any[]=[],errors:string[]=[],requests:string[]=[];let pending:(()=>void)|undefined;
const initial={backend:'game-runtime',sessionId:'session:panel',generation:1,sequence:0,tick:0,seed:1,stateHash:null,durationMs:null,status:'running'} as any;
const runtimeStore=createWorkbenchRuntimeStore(initial,{request:cb=>{pending=cb;return 1;},cancel:()=>{pending=undefined;}});
Object.assign(window,{aiGameStudio:{workspace:{playerDiagnostic:async(root:string)=>{requests.push(root);return{ok:true,value:{version:'native-player-diagnostic-session/15',state:'CLOSED',sessionId:null}};}}}});
function Fixture({workspace}:{workspace:any}){
 const openFile=async(file:any,options:any)=>{opened.push({file,options,current:options?.isCurrent?.()});};
 const onError=(text:string)=>errors.push(text),openStaticUploadResource=async(target:any,isCurrent:()=>boolean)=>{staticOpened.push({target,current:isCurrent(),root:workspace.root});};
 BRANCH
}
const root=createRoot(document.getElementById('root')!);let workspace={root:'project:first',files:[{path:'scene.json',revision:1}]};
const settle=async()=>{await new Promise(r=>setTimeout(r,0));flushSync(()=>{});await new Promise(r=>setTimeout(r,0));};
const check=(yes:boolean,message:string)=>{if(!yes)throw Error(message);};
Object.assign(window,{panelProbe:{async run(){
 flushSync(()=>root.render(<Fixture workspace={workspace}/>));await settle();const before=(globalThis as any).__panelRenders;
 const props=(globalThis as any).__panelProps;const beforeMarkup=document.querySelector('.player-diagnostic-panel')!.outerHTML;
 for(let tick=1;tick<=600;tick++)flushSync(()=>{runtimeStore.publish({...initial,sequence:tick,tick});const cb=pending;pending=undefined;cb?.();});
 const renders=(globalThis as any).__panelRenders-before;check(document.querySelector('.runtime-summary-grid strong')?.textContent==='600','Tick did not advance');
 check(beforeMarkup===document.querySelector('.player-diagnostic-panel')!.outerHTML,'Panel markup changed during ticks');
 let current=true;const isCurrent=()=>current,component={kind:'component',source:{path:'scene.json'}},resource={kind:'resource',resource:{path:'mesh.glb'}};
 await props.onOpenMeshUploadSource(component,isCurrent);await props.onOpenUploadSource(component,isCurrent);await props.onOpenMeshUploadSource(resource,isCurrent);
 check(opened.length===2&&opened.every(x=>x.file.revision===1&&x.current)&&staticOpened.length===1,'Valid source routing');
 current=false;await props.onOpenMeshUploadSource(component,isCurrent);await props.onOpenUploadSource(component,isCurrent);await props.onOpenMeshUploadSource(resource,isCurrent);check(opened.length===2&&staticOpened.length===1,'Stale callback was not inert');
 current=true;const failures=[];for(const [key,code]of [['onOpenMeshUploadSource','PLAYER_MESH_UPLOAD_SOURCE_MISSING'],['onOpenUploadSource','PLAYER_UPLOAD_SOURCE_MISSING']]){try{await props[key]({kind:'component',source:{path:'missing.json'}},isCurrent);}catch(e){failures.push(String(e));check(String(e).includes(code),'Missing source error changed');}}check(failures.length===2,'Missing source accepted');
 workspace={...workspace,files:[{path:'scene.json',revision:2}]};flushSync(()=>root.render(<Fixture workspace={workspace}/>));await settle();const replaced=(globalThis as any).__panelProps;await replaced.onOpenUploadSource(component,isCurrent);check(opened.at(-1).file.revision===2,'Stale outer workspace capture');
 const mounts=requests.length;workspace={root:'project:second',files:[{path:'scene.json',revision:3}]};flushSync(()=>root.render(<Fixture workspace={workspace}/>));await settle();check(requests.length===mounts+1&&requests.at(-1)==='project:second','Project mount lifecycle');
 await (globalThis as any).__panelProps.onOpenMeshUploadSource(resource,isCurrent);check(staticOpened.at(-1).root==='project:second','Stale project source');
 flushSync(()=>root.unmount());return{updates:600,renders,tick:600,markupStable:true,sourceRouting:true,staleInert:true,missingErrors:failures,outerReplacement:true,projectRemount:true,retired:!document.getElementById('root')!.firstChild,errors};
}}});`.replace('BRANCH',branch);
 const entry=join(out,arm+'.tsx');writeFileSync(entry,code);files.push(entry);
 const panel=resolve('studio/electron/renderer/PlayerDiagnosticPanel.tsx');let component=readFileSync(panel,'utf8');
 component=component.replace('memo(function PlayerDiagnosticPanel(props: Props) {','memo(function PlayerDiagnosticPanel(props: Props) {\n(globalThis as any).__panelProps=props;');
 const line=component.split('\n').find(s=>s.startsWith('function PlayerDiagnosticPanelBody('));assert(line);
 component=component.replace(line,line+'\n(globalThis as any).__panelRenders=((globalThis as any).__panelRenders??0)+1;');
 const bundle=await build({stdin:{contents:code,resolveDir:dirname(original.path),sourcefile:entry,loader:'tsx'},outfile:join(out,arm+'.js'),bundle:true,platform:'browser',format:'esm',jsx:'automatic',metafile:true,define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent',plugins:[{name:'count-real-panel',setup(b){b.onLoad({filter:/PlayerDiagnosticPanel\.tsx$/},()=>({contents:component,loader:'tsx',resolveDir:dirname(panel)}));}}]});
 Object.keys(bundle.metafile.inputs).forEach(p=>inputs.add(p));
 writeFileSync(join(out,arm+'.html'),`<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module" src="${arm}.js"></script>`);
}
const main=join(out,'main.mjs');writeFileSync(main,`import{app,BrowserWindow}from'electron';import{writeFileSync}from'node:fs';app.on('window-all-closed',()=>{});app.setPath('userData',${JSON.stringify(join(out,'user'))});void(async()=>{await app.whenReady();const rows={};let failure;for(const arm of ['original','candidate']){const win=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});try{await win.loadFile(${JSON.stringify(out)}+'/'+arm+'.html');rows[arm]=await win.webContents.executeJavaScript('window.panelProbe.run()');}catch(e){failure=String(e.stack??e);break;}finally{win.destroy();}}writeFileSync(${JSON.stringify(join(out,'probe.json'))},JSON.stringify({rows,failure,versions:process.versions},null,2));app.exit(failure?1:0);})();`);
const electron=resolve('node_modules/electron/dist/electron.exe');inputs.add(electron);inputs.add(main);let result;
await runEngineGate('N08','engine-product-development/1','diagnostic-callback-stability','ACTUAL_GAME_BRANCH_REACT_PANEL_AND_SOURCE_CALLBACKS',[
 {id:'600-publications-panel-work-and-callback-lifecycle',async run(){
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;const child=spawn(electron,[main],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',b=>stderr+=b);const timer=setTimeout(()=>child.kill(),60000);
  const exit=await new Promise((yes,no)=>{child.once('close',yes);child.once('error',no);}).finally(()=>clearTimeout(timer));writeFileSync(join(out,'process.json'),JSON.stringify({exit,stderr},null,2));result=JSON.parse(readFileSync(join(out,'probe.json'),'utf8'));assert.equal(exit,0,JSON.stringify(result));assert.equal(result.failure,undefined,JSON.stringify(result));
  assert.equal(result.rows.original.renders,600);assert.equal(result.rows.candidate.renders,0);
  for(const r of Object.values(result.rows)){assert.equal(r.updates,600);assert.equal(r.tick,600);assert(r.markupStable&&r.sourceRouting&&r.staleInert&&r.outerReplacement&&r.projectRemount&&r.retired);assert.equal(r.missingErrors.length,2);assert.deepEqual(r.errors,[]);}return result;
 }}
],[...inputs],()=>readdirSync(out).filter(n=>/\.(json|mjs|js|html|tsx)$/.test(n)).map(n=>join(out,n)));
