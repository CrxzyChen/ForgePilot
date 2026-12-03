import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {createControllerAttachmentProjectFixture} from './controller-attachment-project-fixture.ts';
import {createQualifiedControllerProjectFixture} from './controller-qualified-project-fixture.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {runEngineGate} from './evidence.ts';
const base='artifacts/engine-functional/r15-controller-attachment-before';mkdirSync(base,{recursive:true});const out=mkdtempSync(resolve(base,'run-')),files:string[]=[],player=resolve('target/debug/ai-game-player.exe');
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-attachment-baseline.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','controller-attachment-before','BASELINE',[{id:'exact-joint15-thirtytwo-real-followers-explicit-document2-and-player2-currently-reject',run(){
 const normal=createQualifiedControllerProjectFixture(join(out,'normal'));
 const original=prepareNativePlayerPackage(normal.root,{id:'fixture:r15-attachment-before',name:'Attachment baseline',version:'1'},normal.manifest.scene,'functional-r15');
 const f=createControllerAttachmentProjectFixture(join(out,'unavailable'));
 assert.equal(f.document.attachments.bindings.length,32);assert.equal(f.scene.objects.length,normal.scene.objects.length+32);
 let error:any;try{prepareNativeProjectDefinition(f.root);}catch(e){error=e;}
 assert.equal(error?.code,'NATIVE_CONTROLLER_RESOURCE_INVALID');
 const payload:any=structuredClone(original.payload);payload.runtime.native.controller.version='native-controller-player/2';payload.runtime.native.controller.attachments=f.document.attachments;
 const path=join(normal.root,'unavailable-player.json');writeFileSync(path,JSON.stringify(payload));
 const c=spawnSync(player,['--package',path,'--verify'],{encoding:'utf8',windowsHide:true,timeout:60000});assert(!c.error);assert.notEqual(c.status,0);assert((c.stdout+c.stderr).includes('NATIVE_CONTROLLER_PLAYER_INVALID'));
 const raw=join(out,'baseline.json');writeFileSync(raw,JSON.stringify({compiler:{code:error.code,message:error.message},player:{exit:c.status,stdout:c.stdout,stderr:c.stderr},followers:32}));
 files.push(raw,...readdirSync(out,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
 return{raw,compiler:'NOT_IMPLEMENTED_UNAVAILABLE',independentPlayer:'NOT_IMPLEMENTED_UNAVAILABLE',followers:32,formalP82_02:'NOT_RUN'};
}}],['scripts/engine/check-r15-controller-attachment-baseline.ts','docs/design/R15-CONTROLLER-ATTACHMENT-CONTRACT.json',...Object.keys(deps.metafile!.inputs),player],()=>files);
