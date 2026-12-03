import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {PlayerDiagnosticService} from '../../studio/workspace/player-diagnostic-service.ts';
import {readJson,runEngineGate,hashFile} from './evidence.ts';
const prior='artifacts/engine-functional/r17-animation-derived-upload/native-audit-zekjy3hj/audit.json';
const audit=readJson(prior),fixturePath=audit.fixture.path,fixture=readJson(fixturePath);
assert.equal(hashFile(fixturePath),audit.fixture.sha256);
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused',metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','animation-host-baseline','BASELINE',[
 {id:'explicit-session15-events2-admission',async run(){
  const service=new PlayerDiagnosticService({projectRoot:fixture.root,executable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
  try{const status=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/15'});assert.equal(status.state,'RUNNING');const sample=await service.execute('player.diagnostics.frame-uploads',{sessionId:status.sessionId});assert.equal(sample.sample.data.format,'native-player-frame-upload-events/2');const closed=await service.execute('player.diagnostics.stop',{sessionId:status.sessionId});assert(closed.graceful&&!closed.forced&&closed.closeWitness?.teardownComplete);return{status,sample,closed};}finally{service.dispose();}
 }}
],[process.argv[1],prior,fixturePath,'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v15.json','target/debug/ai-game-player.exe','target/debug/game-runtime.exe',...Object.keys(fixture.hashes),...Object.keys(deps.metafile.inputs)]);
