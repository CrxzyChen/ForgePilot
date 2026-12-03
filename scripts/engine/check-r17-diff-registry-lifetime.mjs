import assert from 'node:assert/strict';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import {spawn} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,copyFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const mode=process.argv[2];assert(['baseline','candidate'].includes(mode));
const profile='docs/testing/R17-DIFF-REGISTRY-LIFETIME-v1.json',base=resolve('artifacts/engine-functional/r17-diff-registry-lifetime');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,mode+'-')),source='studio/electron/renderer/SourceEditor.tsx';
const inputs=[source,profile,process.argv[1],'scripts/engine/r17-diff-registry-lifetime-probe.tsx','scripts/engine/r17-diff-registry-lifetime-main.cjs','studio/electron/renderer/styles.css','studio/electron/renderer/monaco-environment.ts','package-lock.json','node_modules/monaco-editor/package.json','node_modules/monaco-editor/esm/vs/editor/browser/services/abstractCodeEditorService.js','node_modules/monaco-editor/esm/vs/editor/browser/widget/diffEditor/diffEditorWidget.js','node_modules/monaco-editor/esm/vs/editor/browser/widget/diffEditor/delegatingEditorImpl.js','node_modules/monaco-editor/esm/vs/editor/standalone/browser/standaloneCodeEditor.js','node_modules/monaco-editor/esm/vs/editor/standalone/browser/standaloneServices.js'];
const frozenSource=process.argv[3]?resolve(process.argv[3]):null;if(frozenSource){assert.equal(mode,'baseline');inputs.push(frozenSource);}
if(mode==='candidate')inputs.push('studio/electron/renderer/monaco-diff-owner.ts');
const bindings=Object.fromEntries(inputs.map(p=>[p,hashFile(p)]));copyFileSync(source,join(out,'SourceEditor.before.tsx'));writeFileSync(join(out,'index.html'),'<html><body><div id="root"></div><script type="module" src="/scripts/engine/r17-diff-registry-lifetime-probe.tsx"></script></body></html>');
await build({configFile:false,root:process.cwd(),base:'./',plugins:[...(frozenSource?[{name:'frozen-pre-edit-source',enforce:'pre',load(id){if(id.replaceAll('\\','/')===resolve(source).replaceAll('\\','/'))return readFileSync(frozenSource,'utf8');}}]:[]),react()],build:{outDir:join(out,'app'),emptyOutDir:false,sourcemap:true,rolldownOptions:{input:join(out,'index.html')}}});
const html=walk(join(out,'app')).find(p=>p.endsWith('index.html'));assert(html);
const exe=resolve('node_modules/electron/dist/electron.exe'),env={...process.env};delete env.ELECTRON_RUN_AS_NODE;const child=spawn(exe,[resolve('scripts/engine/r17-diff-registry-lifetime-main.cjs'),html,out,mode],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',forced=false;child.stdout.on('data',v=>stdout+=v);child.stderr.on('data',v=>stderr+=v);const timer=setTimeout(()=>{forced=true;child.kill();},180000);const exit=await new Promise(r=>child.on('close',(code,signal)=>r({code,signal})));clearTimeout(timer);
writeFileSync(join(out,'stdout.txt'),stdout);writeFileSync(join(out,'stderr.txt'),stderr);const raw=readJson(join(out,'raw.json'));const result={mode,status:raw.status,exit,forced,raw:{path:join(out,'raw.json'),sha256:hashFile(join(out,'raw.json'))},bindings,changedInputs:inputs.filter(p=>hashFile(p)!==bindings[p]),qualification:'NOT_RUN',formalAdmission:false};writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2)+'\n');assert.equal(exit.code,0);assert.equal(forced,false);assert.equal(raw.status,'COLLECTED');assert.deepEqual(result.changedInputs,[]);console.log(JSON.stringify({out,residualDiffs:raw.repeat.final.diffEditors.length,residualContainers:raw.repeat.final.domListenerContainers.length}));

