import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdirSync,mkdtempSync,writeFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const base=resolve('artifacts/engine-functional/r17-static-resource-open');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'view-'));
const electron=createRequire(import.meta.url)('electron');const artifacts=[];
const inputs=[process.argv[1],electron,'scripts/engine/r17-static-resource-view-main.mjs','docs/design/R17-STATIC-RESOURCE-OPEN-v1.json',...walk('studio').filter(p=>/\.(ts|tsx|css|json)$/u.test(p))];
await runEngineGate('R17','r17-studio-ai-delivery/1','static-resource-view','BASELINE',[{id:'actual-readonly-view-controlled-bytes',async run(){
 await build({entryPoints:['scripts/engine/r17-static-resource-view-main.mjs'],outfile:join(out,'main.mjs'),bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent'});
 await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{StaticResourceView}from'./studio/electron/renderer/StaticResourceView.tsx';import{prepareStaticResourceDocument,disposeStaticResourceDocument}from'./studio/electron/renderer/static-resource-document.ts';import'./studio/electron/renderer/styles.css';const root=createRoot(document.getElementById('root'));let previous=null;window.show=async(path,data,image=null)=>{const bytes=Uint8Array.from(data),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');const target={format:'native-player-static-upload-source-target/1',category:image?'static-texture':'static-mesh-vertices',resource:{path,contentSha256:hash}};const document=await prepareStaticResourceDocument({format:'static-upload-resource/1',target,contentSha256:hash,bytes:bytes.length,assetKind:image?'image':'mesh',data:bytes,image},target,()=>true);disposeStaticResourceDocument(previous);previous=document;root.render(<StaticResourceView key={path+hash} document={document}/>);return{hash,preview:document.preview};};`,resolveDir:process.cwd(),loader:'tsx'},outfile:join(out,'view.js'),bundle:true,platform:'browser',format:'esm',jsx:'automatic',logLevel:'silent'});
 writeFileSync(join(out,'index.html'),'<html><head><link rel="stylesheet" href="view.css"></head><body><main id="root"></main><script type="module" src="view.js"></script></body></html>');
 writeFileSync(join(out,'config.json'),JSON.stringify({out}));const env={...process.env,NODE_OPTIONS:''};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(electron,[join(out,'main.mjs'),join(out,'config.json')],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);const timer=setTimeout(()=>child.kill(),60000);const code=await new Promise(r=>child.once('close',r));clearTimeout(timer);
 writeFileSync(join(out,'stdout.txt'),stdout);writeFileSync(join(out,'stderr.txt'),stderr);for(const name of readdirSync(out))if(/\.(png|json|txt)$/u.test(name))artifacts.push(join(out,name));assert.equal(code,0,stderr+stdout);const report=readJson(join(out,'observations.json'));assert.equal(report.status,'PASS');return report;
}}],inputs,()=>artifacts);
