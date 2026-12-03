import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdirSync,mkdtempSync,writeFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const base=resolve('artifacts/engine-functional/r17-scene-resource-context');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'lifecycle-'));
const inputs=[process.argv[1],'scripts/engine/r17-scene-resource-lifecycle-main.mjs','docs/design/R17-SCENE-RESOURCE-CONTEXT-v1.json',...walk('studio').filter(p=>/\.(ts|tsx|css|json)$/u.test(p))];
const electron=createRequire(import.meta.url)('electron');inputs.push(electron);const artifacts=[];
await runEngineGate('R17','r17-studio-ai-delivery/1','scene-resource-lifecycle','CONTROLLED_ACTUAL_HOOK',[{id:'context-owner-scene-refresh-and-drag-lifetime',async run(){
 for(const[entry,file,platform,format]of [['studio/electron/preload.ts','preload.cjs','node','cjs'],['scripts/engine/r17-scene-resource-lifecycle-main.mjs','main/main.mjs','node','esm']])await build({entryPoints:[entry],outfile:join(out,file),bundle:true,platform,format,packages:'external',logLevel:'silent'});
 await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{useSceneResourceContext}from'./studio/electron/renderer/use-scene-resource-context.ts';const root=createRoot(document.getElementById('root'));function View({project,path,scene,refresh,drag}){const state=useSceneResourceContext(project,path,scene,refresh);return <output data-status={state.status} data-path={state.data?.source.path} data-scene={state.data?.source.sceneId} data-binding={state.data?.state} data-resources={state.data?.resources.length} data-drag={drag}>{state.error??''}</output>;}window.mount=(project,path,scene,refresh=0,drag=0)=>root.render(project===null?null:<View {...{project,path,scene,refresh,drag}}/>);`,resolveDir:process.cwd(),loader:'tsx'},outfile:join(out,'hook.js'),bundle:true,platform:'browser',format:'esm',jsx:'automatic',logLevel:'silent'});
 writeFileSync(join(out,'index.html'),'<html><body><main id="root"></main><script type="module" src="hook.js"></script></body></html>');writeFileSync(join(out,'config.json'),JSON.stringify({out}));
 const env={...process.env,NODE_OPTIONS:''};delete env.ELECTRON_RUN_AS_NODE;const child=spawn(electron,[join(out,'main/main.mjs'),join(out,'config.json')],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>stdout=(stdout+b).slice(-262144));child.stderr.on('data',b=>stderr=(stderr+b).slice(-262144));const timer=setTimeout(()=>child.kill(),60000);const code=await new Promise(r=>child.once('close',r));clearTimeout(timer);
 writeFileSync(join(out,'stdout.txt'),stdout);writeFileSync(join(out,'stderr.txt'),stderr);for(const name of readdirSync(out))if(/\.(json|txt)$/u.test(name))artifacts.push(join(out,name));assert.equal(code,0,stderr+stdout);const report=readJson(join(out,'observations.json'));assert.equal(report.status,'PASS');return report;
}}],inputs,()=>artifacts);
