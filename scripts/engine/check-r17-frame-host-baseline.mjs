import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {PlayerDiagnosticService} from '../../studio/workspace/player-diagnostic-service.ts';
import {readJson,runEngineGate} from './evidence.ts';
const fixturePath='artifacts/engine-functional/r17-controller-texture-window/fixture-9tQlPk/fixture.json';
const fixture=readJson(fixturePath);
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused',metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','frame-host-baseline','BASELINE',[
 {id:'explicit-session14-admission',async run(){
  const service=new PlayerDiagnosticService({projectRoot:fixture.root,executable:'target/debug/ai-game-player.exe',uiFontPath:'third-party/ai-game-sans-sc/AIGameSansSC.ttf'});
  try{const status=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/14'});assert.equal(status.state,'RUNNING');const sample=await service.execute('player.diagnostics.frame-uploads',{sessionId:status.sessionId});assert.equal(sample.sample.status,'FRAME_UPLOADS_OBSERVED');const closed=await service.execute('player.diagnostics.stop',{sessionId:status.sessionId});assert(closed.graceful&&!closed.forced&&closed.closeWitness);return{status,sample,closed};}finally{service.dispose();}
 }}
],[process.argv[1],fixturePath,'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v14.json','target/debug/ai-game-player.exe','target/debug/game-runtime.exe',...Object.keys(deps.metafile.inputs)]);
