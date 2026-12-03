// Targeted real Chromium input/focus regression. No native engine or visible Workbench.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),base=join(repo,'artifacts/c10-local-reflections-20261106');
const [label]=process.argv.slice(2);assert(/^inspector-cancel-(?:before|after)-[0-9]+$/u.test(label??''));
const out=join(base,label);assert(!existsSync(out));mkdirSync(out);
const actor=`import React,{useState}from'react';import{createRoot}from'react-dom/client';import{ComponentFieldEditor}from'./studio/electron/renderer/ComponentFieldEditor.tsx';import'./studio/electron/renderer/styles.css';
const root=createRoot(document.getElementById('app'));let generation=0;
window.mount=(vector)=>{window.calls=[];window.fail=false;window.hold=false;window.events=[];root.render(<Harness key={++generation} vector={vector}/>);};
for(const type of ['pointerdown','mousedown','mouseup','click','blur','focus','keydown'])document.addEventListener(type,e=>window.events?.push({type,target:e.target?.getAttribute?.('aria-label')??e.target?.textContent?.slice(0,20),related:e.relatedTarget?.getAttribute?.('aria-label')??e.relatedTarget?.textContent?.slice(0,20),key:e.key??null}),true);
function Harness({vector}){const[value,setValue]=useState(vector?{x:4.5,y:2,z:3}:4.5);window.value=value;
 const commit=async next=>{window.calls.push(next);await new Promise(r=>setTimeout(r,80));if(window.hold)await new Promise(r=>window.release=r);if(window.fail)throw Error('NATIVE_CAMERA_EXPOSURE_INVALID');setValue(next);};
 return <ComponentFieldEditor field={{name:vector?'halfExtents':'blendDistance',type:vector?'vec3':'number',default:vector?{x:4.5,y:2,z:3}:4.5}} value={value} disabled={false} onCommit={commit}/>;}
window.edit=(label,value)=>{const e=document.querySelector('input[aria-label="'+label+'"]');e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,value);e.dispatchEvent(new Event('input',{bubbles:true}));};
window.snapshot=()=>({calls:structuredClone(window.calls),source:structuredClone(window.value),inputs:[...document.querySelectorAll('#app input')].map(e=>({label:e.getAttribute('aria-label'),value:e.value,disabled:e.disabled})),alert:document.querySelector('[role=alert]')?.textContent??null,button:document.querySelector('.component-field-error button')?{disabled:document.querySelector('.component-field-error button').disabled,focused:document.activeElement===document.querySelector('.component-field-error button')}:null,active:document.activeElement?.getAttribute('aria-label')??document.activeElement?.textContent?.slice(0,20),events:window.events});`;
const compiled=await build({stdin:{contents:actor,resolveDir:repo,loader:'tsx'},bundle:true,platform:'browser',format:'esm',jsx:'automatic',outfile:join(out,'renderer.js'),metafile:true,logLevel:'silent'});
writeFileSync(join(out,'actor.tsx'),actor);writeFileSync(join(out,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="renderer.css"></head><body><main id="app" style="width:300px"></main><button id="outside">Outside</button><script type="module" src="renderer.js"></script></body></html>');
const main=`import{app,BrowserWindow}from'electron';import{writeFileSync}from'node:fs';import assert from'node:assert/strict';const out=${JSON.stringify(out)};app.setPath('userData',out+'/profile');app.whenReady().then(async()=>{const win=new BrowserWindow({width:500,height:400,show:false,webPreferences:{backgroundThrottling:false,contextIsolation:false,nodeIntegration:false}});let code=1;try{await win.loadFile(out+'/index.html');win.webContents.focus();const result=await (${cases.toString()})(win,assert,out,writeFileSync);writeFileSync(out+'/result.json',JSON.stringify(result,null,2));code=result.failed?1:0;}catch(e){writeFileSync(out+'/harness-failure.json',JSON.stringify({message:String(e),stack:e.stack},null,2));}finally{win.destroy();app.exit(code);}});`;
writeFileSync(join(out,'main.mjs'),main);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const paths=[fileURLToPath(import.meta.url),...Object.keys(compiled.metafile.inputs).filter(p=>!p.startsWith('<')).map(p=>resolve(repo,p))];
const sources=Object.fromEntries(paths.map(p=>[p,sha(p)]));writeFileSync(join(out,'sources.json'),JSON.stringify(sources,null,2));
const electron=createRequire(import.meta.url)('electron'),env={...process.env,NODE_OPTIONS:''};delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(electron,[join(out,'main.mjs')],{cwd:repo,windowsHide:true,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);const timer=setTimeout(()=>child.kill(),60000);const exit=await new Promise(r=>child.once('close',r));clearTimeout(timer);
writeFileSync(join(out,'stdout.log'),stdout);writeFileSync(join(out,'stderr.log'),stderr);const changed=Object.entries(sources).filter(([p,h])=>sha(p)!==h).map(([p])=>p);
writeFileSync(join(out,'terminal.json'),JSON.stringify({exit,sourcesUnchanged:changed.length===0,changed,electronSha256:sha(electron),scope:'Hidden actual Electron/Chromium input dispatch; not ordinary Workbench, native rendering or OS physical input qualification.'},null,2));
console.log(JSON.stringify({out,exit,changed}));process.exitCode=exit!==0||changed.length?1:0;

async function cases(win,assert,out,writeFileSync){
 const sleep=ms=>new Promise(r=>setTimeout(r,ms)),run=code=>win.webContents.executeJavaScript(code),rows=[];
 const state=()=>run('window.snapshot()');
 const mount=async vector=>{await run(`window.mount(${vector})`);await sleep(40);};
 const key=async keyCode=>{win.webContents.sendInputEvent({type:'keyDown',keyCode});win.webContents.sendInputEvent({type:'keyUp',keyCode});await sleep(35);};
 const click=async selector=>{const point=await run(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});await sleep(25);win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point});await sleep(130);};
 const invalid=async(vector)=>{await mount(vector);await run(`window.fail=true;window.edit(${JSON.stringify(vector?'halfExtents.x':'blendDistance')},'0')`);await sleep(35);await key('ENTER');await sleep(130);const s=await state();assert.equal(s.calls.length,1);assert.equal(s.inputs[0].value,'0');assert.equal(s.alert,'NATIVE_CAMERA_EXPOSURE_INVALID');assert.equal(s.active,vector?'halfExtents.x':'blendDistance');return s;};
 const test=async(name,fn)=>{let detail;try{detail=await fn();rows.push({name,status:'PASS',detail});}catch(e){rows.push({name,status:'FAIL',error:String(e),detail:await state()});}writeFileSync(out+'/cases.json',JSON.stringify(rows,null,2));};
 await test('mouse-cancel-focused-rejected-vector-once-does-not-resubmit',async()=>{const before=await invalid(true);await click('.component-field-error button');const after=await state();writeFileSync(out+'/mouse-after.png',(await win.webContents.capturePage()).toPNG());assert.equal(after.calls.length,1,'Cancel blur resubmitted the rejected value');assert.equal(after.inputs[0].value,'4.5');assert.equal(after.alert,null);assert.deepEqual(after.source,{x:4.5,y:2,z:3});return{before,after};});
 await test('keyboard-tab-to-cancel-then-space-does-not-resubmit',async()=>{const before=await invalid(false);await key('TAB');let after=await state();assert.equal(after.button?.focused,true,'Tab lost cancel button before activation');await key('SPACE');await sleep(120);after=await state();assert.equal(after.calls.length,1);assert.equal(after.inputs[0].value,'4.5');assert.equal(after.alert,null);return{before,after};});
 await test('normal-outside-blur-still-submits-once',async()=>{await mount(false);await run("window.edit('blendDistance','5')");await sleep(35);await click('#outside');const after=await state();assert.deepEqual(after.calls,[5]);assert.equal(after.source,5);assert.equal(after.alert,null);return after;});
 await test('blur-without-related-target-still-submits-once',async()=>{await mount(false);await run("window.edit('blendDistance','6')");await sleep(35);await run("document.querySelector('input').blur()");await sleep(130);const after=await state();assert.deepEqual(after.calls,[6]);assert.equal(after.source,6);assert.equal(after.alert,null);return after;});
 await test('pending-write-cannot-be-cancelled-as-local-draft',async()=>{await invalid(false);await run("window.fail=false;window.hold=true;window.edit('blendDistance','2')");await sleep(35);await key('ENTER');await sleep(110);const pending=await state();assert.equal(pending.inputs[0].disabled,true);assert(!pending.button||pending.button.disabled);assert.equal(pending.calls.length,2);await key('ESCAPE');assert.equal((await state()).calls.length,2);await run('window.release()');await sleep(90);const after=await state();assert.equal(after.source,2);assert.equal(after.inputs[0].value,'2');assert.equal(after.inputs[0].disabled,false);return{pending,after};});
 return{status:rows.every(r=>r.status==='PASS')?'PASS':'FAIL',passed:rows.filter(r=>r.status==='PASS').length,failed:rows.filter(r=>r.status==='FAIL').length,ignored:0,cases:rows,method:'Real webContents.sendInputEvent mouse down/up and keyboard Tab/Space/Enter; delayed 80ms backend-shaped rejection. Setup edits use React input event, not source writes. Hidden window never replaces the active Workbench.'};
}
