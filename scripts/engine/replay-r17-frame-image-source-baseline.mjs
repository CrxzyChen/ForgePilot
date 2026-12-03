import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readJson,hashFile,runEngineGate} from './evidence.ts';
const beforePath='artifacts/engine-functional/R17/frame-image-source-baseline/run-75SzAA/result.json',before=readJson(beforePath),bound=new Map();
for(const[p,s]of Object.entries(before.sourceSnapshots)){const q=resolve(dirname(beforePath),s);assert.equal(hashFile(q),before.hashes[p]);bound.set(resolve(p),q);}
const base=resolve('artifacts/engine-functional/r17-frame-image-source');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'frozen-host-'));
const plugin={name:'verified-before-implementation-studio',setup(b){b.onLoad({filter:/\.(ts|tsx)$/},args=>{if(!args.path.includes('studio'))return;const snapshot=bound.get(resolve(args.path));assert(snapshot,'Missing frozen Studio source '+args.path);return{contents:readFileSync(snapshot,'utf8'),loader:'ts',resolveDir:dirname(args.path)};});}};
for(const[entry,file]of [['studio/workspace/player-diagnostic-service.ts','service/service.mjs'],['studio/workspace/player-diagnostic-worker.ts','player-diagnostic-worker/worker.js']])await build({entryPoints:[entry],outfile:join(out,file),plugins:[plugin],bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent'});
const {PlayerDiagnosticService}=await import(pathToFileURL(join(out,'service/service.mjs')).href);
const priorPath='artifacts/engine-functional/R17/player-diagnostic-commands-v14/run-AFfxF7/result.json',prior=readJson(priorPath),raw=Object.keys(prior.artifactHashes).find(p=>p.endsWith('observations.json')),row=readJson(raw).find(r=>r.id==='ui2'&&r.entry==='human-service');
const target={format:'native-player-frame-image-source-target/1',role:'image',resource:{id:row.textures.image[0].resource.id,contentSha256:row.textures.image[0].resource.contentSha256}},journal=join(out,'operations.json'),events=[];
await runEngineGate('R17','r17-studio-ai-delivery/1','frame-image-source-frozen-baseline','FROZEN_BASELINE_REPLAY',[{id:'session14-current-image-source',async run(){
 const service=new PlayerDiagnosticService({projectRoot:row.root,executable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});let session;
 try{const start=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/14'});events.push({start});session=start.sessionId;assert.equal(start.state,'RUNNING');try{const receipt=await service.execute('player.diagnostics.frame-source',{sessionId:session,target});assert.equal(receipt.format,'native-player-frame-image-source-verification/1');}catch(e){events.push({code:e.code,message:e.message});throw e;}}
 finally{if(session){const closed=await service.execute('player.diagnostics.stop',{sessionId:session});events.push({closed});assert(closed.graceful&&!closed.forced&&closed.closeWitness);}service.dispose();writeFileSync(journal,JSON.stringify(events,null,2));}
}}],[process.argv[1],beforePath,priorPath,raw,...bound.values(),join(out,'service/service.mjs'),join(out,'player-diagnostic-worker/worker.js'),'target/debug/ai-game-player.exe','target/debug/game-runtime.exe','docs/design/R17-FRAME-IMAGE-SOURCE-v1.json'],()=>[journal]);
