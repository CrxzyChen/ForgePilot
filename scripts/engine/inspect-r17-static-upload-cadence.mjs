import {mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {PlayerDiagnosticService} from '../../studio/workspace/player-diagnostic-service.ts';
import {hashFile} from './evidence.ts';
const root=resolve('artifacts/engine-functional/r17-player-diagnostic-commands-v10/run-V0v4Nc/sprite-0/human-service');
const out=mkdtempSync(resolve('artifacts/engine-functional/r17-player-diagnostic-commands-v10/cadence-'));
const service=new PlayerDiagnosticService({projectRoot:root,executable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
const rows=[];let state;try{state=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/10'});
 for(let i=0;i<64;i++){rows.push(await service.execute('player.diagnostics.static-uploads',{sessionId:state.sessionId}));await new Promise(r=>setTimeout(r,25));}
 const resources=await service.execute('player.diagnostics.renderer',{sessionId:state.sessionId});
 const decode=await service.execute('player.diagnostics.read',{sessionId:state.sessionId});
 const closed=await service.execute('player.diagnostics.stop',{sessionId:state.sessionId});
 writeFileSync(join(out,'result.json'),JSON.stringify({scope:'DIAGNOSTIC_NOT_ACCEPTANCE',root,state,rows,resources,decode,closed,binary:{path:resolve('target/debug/ai-game-player.exe'),sha256:hashFile('target/debug/ai-game-player.exe')}},null,2));
 console.log(JSON.stringify({out,events:rows.reduce((n,r)=>n+r.sample.data.events.length,0),resources:resources.sample.data}));
}finally{if(state)await service.execute('player.diagnostics.stop',{sessionId:state.sessionId,mode:'force'});service.dispose();}
