import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { hashFile, runEngineGate } from './evidence.ts';

const contract='docs/testing/R16-LIVE-TEXT-STYLE-COST.json';
const spec=JSON.parse(readFileSync(contract,'utf8'));
const prior=JSON.parse(readFileSync(spec.priorContract,'utf8'));
assert.equal(hashFile(prior.source),prior.sha256);
const original=readFileSync(prior.source,'utf8').replaceAll('\r\n','\n');
assert.equal(readFileSync('studio/electron/renderer/native-ui-surface-v2.ts','utf8').replaceAll('\r\n','\n'),original);
const base=resolve('artifacts/engine-functional/r16-live-text-style-cost');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-'));
const probePath='scripts/engine/r16-live-text-style-probe.ts';
let probe=readFileSync(probePath,'utf8');
const edits=[
  ['update(text: string, dpi: number) {','update(text: string, dpi: number, observe = true) {'],
  ["    const canvas = root.querySelector('canvas')!;","    if (!observe) return;\n    const canvas = root.querySelector('canvas')!;"],
  ['window.getComputedStyle = originalStyle; document.fonts.delete(face); css.remove(); parent.remove(); other.remove();','window.getComputedStyle = originalStyle;'],
];
for(const [from,to] of edits){assert.equal(probe.split(from).length,2);probe=probe.replace(from,to);}
probe+=`
let costOwner: ReturnType<typeof owner>|undefined,costDpi=1;
Object.assign(window,{
 costPrepare(dpi:number){costDpi=dpi;costOwner=owner(Candidate);for(let i=0;i<120;i++)costOwner.update('帧'+i,dpi,false);return costOwner.surface.work;},
 costRun(){if(!costOwner)throw Error('NO_OWNER');const started=performance.now();for(let i=0;i<6000;i++)costOwner.update('帧'+(i+120),costDpi,false);return{paints:6000,elapsedMs:performance.now()-started,work:costOwner.surface.work};},
 costRetire(){if(!costOwner)throw Error('NO_OWNER');costOwner.close();const work=costOwner.surface.work;costOwner=undefined;return work;}
});
`;
const files=[];const inputs=new Set([process.argv[1],contract,spec.priorContract,spec.priorPixelEvidence,prior.source,probePath,'studio/electron/renderer/native-ui-surface-v2.ts','package-lock.json']);
const font=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');inputs.add(font);
const electron=createRequire(import.meta.url)('electron');inputs.add(electron);
const apps={};
for(const mode of ['baseline','candidate']){
 const dir=join(out,mode);mkdirSync(dir);apps[mode]=dir;
 let candidate=original;
 // Keep the original paired pixel oracle on the existing candidate even in
 // baseline-cost parents; select the measured class separately below.
 for(const [from,to]of [
  ['  readonly #root: HTMLElement;','  readonly #root: HTMLElement;\n  #textStyle?: CSSStyleDeclaration;'],
  ['    this.#root = root;','    this.#root = root;\n    this.#textStyle = getComputedStyle(root);'],
  ['context.fillStyle = getComputedStyle(this.#root)','context.fillStyle = this.#textStyle!'],
  ['  dispose() {','  dispose() {\n    this.#textStyle = undefined;'],
 ]){assert.equal(candidate.split(from).length,2);candidate=candidate.replace(from,to);}
 const selected=mode==='baseline'?probe.replace('costOwner=owner(Candidate);','costOwner=owner(Original);'):probe;
 const bundled=await build({stdin:{contents:selected,sourcefile:resolve(probePath),resolveDir:resolve('scripts/engine'),loader:'ts'},outfile:join(dir,'renderer.js'),bundle:true,platform:'browser',format:'esm',metafile:true,sourcemap:true,logLevel:'silent',plugins:[{name:'isolated-surface',setup(api){
  api.onResolve({filter:/^r16-original-surface$/},()=>({path:resolve(prior.source),namespace:'original-surface'}));
  api.onLoad({filter:/.*/,namespace:'original-surface'},()=>({contents:original,loader:'ts',resolveDir:resolve('studio/electron/renderer')}));
  api.onLoad({filter:/[\\/]native-ui-surface-v2\.ts$/},()=>({contents:candidate,loader:'ts',resolveDir:resolve('studio/electron/renderer')}));
 }}]});
 for(const p of Object.keys(bundled.metafile.inputs))if(!p.startsWith('original-surface:')&&p!=='<stdin>')inputs.add(p);
 writeFileSync(join(dir,'specialized-probe.ts'),selected);writeFileSync(join(dir,'candidate.ts'),candidate);
 writeFileSync(join(dir,'index.html'),'<script type="module" src="renderer.js"></script>');
 writeFileSync(join(dir,'preload.cjs'),`require('electron').contextBridge.exposeInMainWorld('styleProbe',{font:()=>new Uint8Array(require('node:fs').readFileSync(${JSON.stringify(font)}))});`);
 for(const p of ['renderer.js','renderer.js.map','specialized-probe.ts','candidate.ts','index.html','preload.cjs'])files.push(join(dir,p));
}
const main=join(out,'main.cjs');writeFileSync(main,`
const{app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path');
const [dir,out]=process.argv.slice(2);app.setPath('userData',path.join(out,'user-data'));
app.whenReady().then(async()=>{let w,result;try{
 w=new BrowserWindow({show:false,webPreferences:{sandbox:false,preload:path.join(dir,'preload.cjs')}});await w.loadFile(path.join(dir,'index.html'));
 const js=s=>w.webContents.executeJavaScript(s);for(let i=0;i<200;i++){if(await js('typeof window.costRun==="function"'))break;await new Promise(r=>setTimeout(r,25));}
 const pixels=await js('window.probe()');if(pixels.totalComparisons!==1824)throw Error('PIXELS_INCOMPLETE');
 w.webContents.debugger.attach('1.3');const call=(m,p={})=>w.webContents.debugger.sendCommand(m,p);const rows=[];
 for(const dpi of [1,1.5,2]){
  const warm=await js('window.costPrepare('+dpi+')');
  await call('HeapProfiler.startSampling',{samplingInterval:4096,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});
  const measured=await js('window.costRun()');const profile=await call('HeapProfiler.stopSampling');
  fs.writeFileSync(path.join(out,'profile-'+dpi+'.json'),JSON.stringify(profile));
  const retired=await js('window.costRetire()');let estimatedBytes=0,nodes=0;const walk=n=>{nodes++;estimatedBytes+=n.selfSize;for(const c of n.children)walk(c)};walk(profile.profile.head);
  if(measured.paints!==6000||retired.nodes!==0||retired.spareNodes!==0)throw Error('WORK_OR_RETIREMENT');
  rows.push({dpi,warm,...measured,retired,estimatedBytes,nodes,samples:profile.profile.samples.length});
 }
 result={status:'PASS',pixels,rows,pid:process.pid,versions:process.versions,qualification:'NOT_RUN'};
}catch(e){result={status:'FAIL',error:String(e.stack??e)}}fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));w?.destroy();app.exit(result.status==='PASS'?0:1)});
`);files.push(main);
const cases=[];
for(let repetition=1;repetition<=3;repetition++)for(const mode of repetition%2?['baseline','candidate']:['candidate','baseline']){
 cases.push({id:mode+'-'+repetition+'-three-dpr-warm-paint-cost',run(){
  const arm=join(out,mode+'-'+repetition);mkdirSync(arm);const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
  const ran=spawnSync(electron,[main,apps[mode],arm],{env,windowsHide:true,encoding:'utf8',timeout:180000});
  writeFileSync(join(arm,'process.json'),JSON.stringify({exit:ran.status,error:ran.error?.message,stdout:ran.stdout,stderr:ran.stderr}));
  files.push(join(arm,'process.json'),join(arm,'result.json'));
  const receipt=join(arm,'result.json'),result=JSON.parse(readFileSync(receipt,'utf8'));assert.equal(ran.status,0,JSON.stringify(result));assert.equal(result.status,'PASS');
  for(const dpi of [1,1.5,2])files.push(join(arm,'profile-'+dpi+'.json'));
  const totals={estimatedBytes:result.rows.reduce((n,r)=>n+r.estimatedBytes,0),elapsedMs:result.rows.reduce((n,r)=>n+r.elapsedMs,0)};
  console.log(JSON.stringify({mode,repetition,...totals}));return{mode,repetition,receipt,...totals};
 }});
}
await runEngineGate('R16',spec.identity,'live-text-style-cost','ISOLATED_REAL_CHROMIUM_PAINT_ALLOCATION_NOT_RSS',cases,[...inputs],()=>files);
