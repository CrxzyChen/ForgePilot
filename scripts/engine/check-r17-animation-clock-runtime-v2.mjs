import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const guiPath=process.argv[2],preparedPath=process.argv[3];assert(guiPath&&preparedPath);
const gui=readJson(guiPath),prepared=readJson(preparedPath);assert.equal(gui.status,'PASS');
for(const[p,h]of Object.entries({...prepared.sources,...prepared.hashes,...gui.artifactHashes}))assert.equal(hashFile(p),h,p);
const observationsPath=Object.keys(gui.artifactHashes).find(p=>p.endsWith('observations.json')),rows=readJson(observationsPath);
const base=resolve('artifacts/engine-functional/r17-animation-clock-authoring');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'runtime-')),artifacts=[];
const backend={imageInspectorExecutable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const runtime=resolve('target/debug/game-runtime.exe');
await runEngineGate('R17','r17-studio-ai-delivery/1','animation-clock-runtime-v2','SCOPED',rows.map(row=>({id:row.id+'-saved-inspector-clock-native-admission',async run(){
 const root=row.root,scene=join(root,'scenes/main.game.json'),before=hashFile(scene),definition=prepareNativeProjectDefinition(root,undefined,backend);
 const selected=definition.command.components.find(([key])=>key.object==='fixture:animation'&&key.component==='fixture:clock');assert(selected);assert.equal(selected[1].value.speedNumerator,3);assert.equal(selected[1].value.speedDenominator,4);assert.equal(selected[1].value.positionTick,0.5);
 const host=await NativeProjectSession.open(root,runtime,{observe:false,render:false,seed:1701,compilerBackend:backend});let result;
 try{const frames=Array.from({length:24},(_,tick)=>[{action:'input:neutral',phase:'value',value:tick%5}]);const advance=[];for(let offset=0;offset<24;offset+=8){const batch=await host.advance(frames.slice(offset,offset+8));assert.equal(batch.failure,null);advance.push(batch);}assert.equal(host.tick,24);const observed=await host.observeNative([selected[0]]);assert.equal(observed.components.length,1);result={id:row.id,tick:host.tick,sourceClock:selected,advance,observed};}finally{await host.close();}
 assert.equal(hashFile(scene),before);const path=join(out,row.id+'.json');writeFileSync(path,JSON.stringify(result,null,2)+'\n');artifacts.push(path);return{nativeTicks:24,failure:null,sourceUnchanged:true,renderingClaim:false};
}})),[process.argv[1],guiPath,preparedPath,observationsPath,runtime,backend.imageInspectorExecutable,backend.uiFontPath,...Object.keys(prepared.sources)],()=>artifacts);console.log(JSON.stringify({out}));
