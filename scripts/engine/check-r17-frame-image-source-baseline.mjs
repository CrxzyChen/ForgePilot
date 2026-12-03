import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {PlayerDiagnosticService} from '../../studio/workspace/player-diagnostic-service.ts';
import {readJson,runEngineGate} from './evidence.ts';
const reportPath='artifacts/engine-functional/R17/player-diagnostic-commands-v14/run-AFfxF7/result.json';
const report=readJson(reportPath),raw=Object.keys(report.artifactHashes).find(p=>p.endsWith('observations.json')),row=readJson(raw).find(r=>r.id==='ui2'&&r.entry==='human-service');
const target={format:'native-player-frame-image-source-target/1',role:'image',resource:{id:row.textures.image[0].resource.id,contentSha256:row.textures.image[0].resource.contentSha256}};
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused',metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','frame-image-source-baseline','BASELINE',[{id:'session14-current-image-source',async run(){
 const service=new PlayerDiagnosticService({projectRoot:row.root,executable:'target/debug/ai-game-player.exe',uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});let session;
 try{const start=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/14'});session=start.sessionId;assert.equal(start.state,'RUNNING');const receipt=await service.execute('player.diagnostics.frame-source',{sessionId:session,target});assert.equal(receipt.format,'native-player-frame-image-source-verification/1');return receipt;}finally{if(session){const closed=await service.execute('player.diagnostics.stop',{sessionId:session});assert(closed.graceful&&!closed.forced&&closed.closeWitness);}service.dispose();}
}}],[process.argv[1],reportPath,raw,'docs/design/R17-FRAME-IMAGE-SOURCE-v1.json','target/debug/ai-game-player.exe','target/debug/game-runtime.exe',...Object.keys(deps.metafile.inputs)]);
