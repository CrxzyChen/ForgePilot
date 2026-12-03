import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import ts from 'typescript';
import {hashFile} from './evidence.ts';
const baseline=process.argv.includes('--baseline');
const base=resolve('artifacts/engine-functional/r17-inspector-focus-recovery');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,baseline?'baseline-':'controls-'));
const workbench=baseline?'artifacts/engine-functional/r17-inspector-field-draft/baseline-ey19UE/workbench-before.tsx':'studio/electron/renderer/Workbench.tsx',old=readFileSync(workbench,'utf8');
const source=ts.createSourceFile(workbench,old,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
function declaration(name){let found;function walk(n){if((ts.isFunctionDeclaration(n)||ts.isVariableDeclaration(n))&&n.name?.getText(source)===name){assert(!found);found=n;}ts.forEachChild(n,walk);}walk(source);assert(found,name);return ts.isVariableDeclaration(found)?'const '+found.getText(source)+';':found.getText(source);}
const legacy=baseline?[declaration('componentValue'),declaration('inputText'),declaration('renderComponentField')].join('\n'):'';
const component=baseline?'return renderComponentField({id:"fixture",data:{[field.name]:value}},field);':'return <ComponentFieldEditor field={field} value={value} disabled={window.disabled} onCommit={commit}/>;';
const code=`import React,{useState}from'react';import{createRoot}from'react-dom/client';${baseline?'':"import{ComponentFieldEditor}from'./studio/electron/renderer/ComponentFieldEditor.tsx';"}import'./studio/electron/renderer/styles.css';const root=createRoot(document.getElementById('app'));let generation=0;window.calls=[];window.mount=(field,value,disabled=false)=>{window.calls=[];window.disabled=disabled;window.fail=false;window.hold=false;root.render(<Harness key={++generation} field={field} initial={value}/>);};function Harness({field,initial}){const[value,setValue]=useState(initial);window.external=setValue;const commit=async v=>{window.calls.push(v);if(window.hold)await new Promise(r=>window.release=r);if(window.fail)throw Error('Fixture rejection');setValue(v);};const updateComponent=(_id,_field,v)=>{void commit(v).catch(()=>{});};${legacy}${component}}`;
const result=await build({stdin:{contents:code,resolveDir:process.cwd(),loader:'tsx'},bundle:true,platform:'browser',format:'esm',jsx:'automatic',outfile:join(out,'renderer.js'),metafile:true,logLevel:'silent'});
writeFileSync(join(out,'workbench-before.tsx'),old);writeFileSync(join(out,'actor-source.tsx'),code);
writeFileSync(join(out,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="renderer.css"></head><body><main id="app" style="width:260px"></main><button id="blur">Outside</button><script type="module" src="renderer.js"></script></body></html>');
const main=`import{app,BrowserWindow}from'electron';import{writeFileSync}from'node:fs';app.setPath('userData',${JSON.stringify(join(out,'profile'))});app.whenReady().then(async()=>{console.log('READY');const win=new BrowserWindow({width:500,height:500,show:true,webPreferences:{backgroundThrottling:false,contextIsolation:false,nodeIntegration:false}});let status=1;try{await win.loadFile(${JSON.stringify(join(out,'index.html'))});const report=await win.webContents.executeJavaScript(\`(${rendererTests.toString()})(${baseline})\`);writeFileSync(${JSON.stringify(join(out,'result.json'))},JSON.stringify(report,null,2));writeFileSync(${JSON.stringify(join(out,'controls.png'))},(await win.webContents.capturePage()).toPNG());win.webContents.setZoomFactor(1.5);await new Promise(r=>setTimeout(r,100));writeFileSync(${JSON.stringify(join(out,'controls-150.png'))},(await win.webContents.capturePage()).toPNG());console.log(JSON.stringify(report));status=report.failed?1:0;}catch(e){console.error(e.stack);}finally{win.destroy();app.exit(status);}});`;
writeFileSync(join(out,'main.mjs'),main);
const electron=createRequire(import.meta.url)('electron');const hashes=Object.fromEntries([process.argv[1],workbench,'docs/design/R17-INSPECTOR-FIELD-DRAFT-v1.json','docs/design/R17-INSPECTOR-FOCUS-RECOVERY-v1.json',electron,...Object.keys(result.metafile.inputs).filter(p=>!p.startsWith('<'))].map(p=>[p,hashFile(p)]));
writeFileSync(join(out,'inputs.json'),JSON.stringify(hashes,null,2));
const env={...process.env,NODE_OPTIONS:''};delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(electron,[join(out,'main.mjs')],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);const timer=setTimeout(()=>child.kill(),60000);const exit=await new Promise(r=>child.once('close',r));clearTimeout(timer);
writeFileSync(join(out,'stdout.txt'),stdout);writeFileSync(join(out,'stderr.txt'),stderr);
const changed=Object.entries(hashes).filter(([p,h])=>hashFile(p)!==h).map(([p])=>p);
writeFileSync(join(out,'execution.json'),JSON.stringify({baseline,exit,changed,hashes,qualification:'NOT_RUN'},null,2));
console.log(JSON.stringify({out,exit,changed,stdout,stderr:stderr.slice(-1200)}));process.exitCode=exit!==0||changed.length?1:0;

async function rendererTests(baseline){
 const tick=()=>new Promise(r=>setTimeout(r,30)),cases=[];
 const check=(v,message)=>{if(!v)throw Error(message);};
 const mount=async(type,value,name='value',disabled=false)=>{window.mount({name,type,default:value},value,disabled);await tick();};
 const edit=async(text,label)=>{const el=label?document.querySelector('input[aria-label="'+label+'"]'):document.querySelector('#app input');el.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,text);el.dispatchEvent(new Event('input',{bubbles:true}));await tick();return el;};
 const blur=async()=>{document.getElementById('blur').focus();await tick();};
 const key=async(el,key,composing=false)=>{el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,isComposing:composing}));await tick();};
 const run=async(id,fn)=>{try{await fn();cases.push({id,status:'PASS'});}catch(e){cases.push({id,status:'FAIL',error:String(e)});}};
 await run('numeric-keystrokes-remain-draft',async()=>{await mount('number',1);await edit('12');check(window.calls.length===0,'Typing dispatched a source mutation');});
 await run('empty-number-never-dispatches',async()=>{await mount('number',1);await edit('');await blur();check(window.calls.length===0,'Empty number dispatched');if(!baseline)check(!!document.querySelector('[role=alert]'),'Missing numeric error');});
 await run('resource-path-remains-draft',async()=>{await mount('resource','old.wav');await edit('assets/new.wav');check(window.calls.length===0,'Partial resource path dispatched');await blur();check(window.calls.length===1&&window.calls[0]==='assets/new.wav','Complete resource did not commit once');});
 await run('disabled-field-cannot-edit',async()=>{await mount('number',1,'value',true);check(document.querySelector('#app input').disabled,'Busy field remains enabled');});
 if(!baseline){
 await run('enter-then-blur-commits-once',async()=>{await mount('number',1);const el=await edit('-1.25e2');await key(el,'Enter');await blur();check(window.calls.length===1&&window.calls[0]===-125,'Duplicate or incorrect numeric commit');});
 await run('escape-discards-and-ime-enter-does-not-submit',async()=>{await mount('string','old');let el=await edit('中文');await key(el,'Enter',true);check(window.calls.length===0,'Composing Enter submitted');await key(el,'Escape');await blur();check(window.calls.length===0&&document.querySelector('#app input').value==='old','Escape persisted draft');});
 await run('vector-preserves-other-axes',async()=>{await mount('vec3',{x:1,y:2,z:3},'position');await edit('-4.5','position.y');await blur();check(JSON.stringify(window.calls)==='[{"x":1,"y":-4.5,"z":3}]','Wrong vector merge');});
 await run('external-value-change-blocks-stale-draft',async()=>{await mount('number',1);await edit('2');window.external(3);await tick();await blur();check(window.calls.length===0&&!!document.querySelector('[role=alert]'),'Stale draft dispatched');await key(document.querySelector('#app input'),'Escape');check(document.querySelector('#app input').value==='3','Reset missed latest source');});
 await run('pending-commit-locks-and-suppresses-duplicate',async()=>{await mount('number',1);window.hold=true;const el=await edit('5');await key(el,'Enter');check(el.disabled&&window.calls.length===1,'Pending edit not locked');await blur();window.release();await tick();check(window.calls.length===1&&!el.disabled,'Pending duplicate or lock remained');});
 await run('command-failure-retains-correctable-draft',async()=>{await mount('number',1);window.fail=true;let el=await edit('7');await key(el,'Enter');check(el.value==='7'&&!!document.querySelector('[role=alert]'),'Failure lost draft/error');window.fail=false;el=await edit('8');await key(el,'Enter');check(JSON.stringify(window.calls)==='[7,8]','Retry lost corrected value');});
 await run('non-finite-and-nondecimal-input-rejected',async()=>{for(const value of['Infinity','NaN','0x10','1e999','-']){await mount('number',1);const el=await edit(value);await key(el,'Enter');check(window.calls.length===0,'Invalid numeric accepted: '+value);}});
 await run('checkbox-and-color-picker-commit-intent',async()=>{await mount('boolean',false);document.querySelector('#app input').click();await tick();check(JSON.stringify(window.calls)==='[true]','Checkbox did not commit');await mount('color','#ffffff');await edit('#123456');check(JSON.stringify(window.calls)==='["#123456"]','Color picker did not commit');});
 await run('selection-change-discards-draft',async()=>{await mount('number',1);await edit('99');await mount('number',3);await blur();check(window.calls.length===0&&document.querySelector('#app input').value==='3','Old owner draft leaked');});
 await run('delayed-rejection-restores-keyboard-focus',async()=>{await mount('number',1);window.hold=true;window.fail=true;const el=await edit('7');await key(el,'Enter');check(el.disabled,'Pending input is not disabled');window.release();await tick();await tick();check(document.activeElement===el,'Rejected keyboard submission lost input focus');await key(el,'Escape');check(el.value==='1','Focused Escape did not cancel retained draft');});
 await run('completion-does-not-steal-other-control-focus',async()=>{await mount('number',1);window.hold=true;const el=await edit('7');await key(el,'Enter');document.getElementById('blur').focus();window.release();await tick();await tick();check(document.activeElement===document.getElementById('blur'),'Completion stole focus');});
 await mount('number',1);await edit('');await blur();
 }
 return{status:cases.every(c=>c.status==='PASS')?'PASS':'FAIL',cases,passed:cases.filter(c=>c.status==='PASS').length,failed:cases.filter(c=>c.status==='FAIL').length,skipped:0,qualification:'NOT_RUN'};
}
