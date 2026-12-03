import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {PlayerDiagnosticService} from '../../studio/workspace/player-diagnostic-service.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const reportPath='artifacts/engine-functional/R17/player-diagnostic-commands-v15/run-v2wlOk/result.json';
const report=readJson(reportPath),raw=Object.keys(report.artifactHashes).find(p=>p.endsWith('observations.json'));
assert.equal(hashFile(raw),report.artifactHashes[raw]);
const row=readJson(raw).find(r=>r.id==='animation'&&r.entry==='human-service');
const {animationId,skinId,meshId,sourceSha256,meshSha256}=row.derived[0].resource;
const target={format:'native-player-animation-upload-source-target/1',role:'animation',resource:{animationId,skinId,meshId,sourceSha256,meshSha256}};
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused',metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','animation-source-baseline','BASELINE',[{id:'session15-current-animation-source',async run(){
 const service=new PlayerDiagnosticService({projectRoot:row.root,executable:'target/debug/ai-game-player.exe',uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});let session;
 try{const start=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/15'});session=start.sessionId;assert.equal(start.state,'RUNNING');const receipt=await service.execute('player.diagnostics.animation-source',{sessionId:session,target});assert.equal(receipt.format,'native-player-animation-upload-source-verification/1');return receipt;}finally{if(session){const closed=await service.execute('player.diagnostics.stop',{sessionId:session});assert(closed.graceful&&!closed.forced&&closed.closeWitness);}service.dispose();}
}}],[process.argv[1],reportPath,raw,'docs/design/R17-ANIMATION-UPLOAD-SOURCE-v1.json','target/debug/ai-game-player.exe','target/debug/game-runtime.exe',...Object.keys(deps.metafile.inputs)]);
