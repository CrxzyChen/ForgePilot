import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {ProjectManager} from '../../../studio/project/project-manager.ts';
import {NativeProjectSession} from '../../../studio/workspace/project-session-service.ts';
import {NativeSessionHost} from '../../../studio/workspace/session-host-service.ts';
import {NativeRuntimeClient} from '../../../studio/runtime-host/adapters/native-runtime-client.ts';
import {PlayerSaveStore} from '../../../studio/runtime-host/player-save-store.ts';
const [binary,attempt]=process.argv.slice(2),exe=resolve(binary),out=resolve('artifacts/engine-product/N12','desktop-platforms-headless-'+attempt);mkdirSync(out);
const hash=b=>createHash('sha256').update(b).digest('hex'),binarySha256=hash(readFileSync(exe));
const invoke=(args)=>spawnSync(exe,args,{encoding:'utf8',windowsHide:true,input:'',timeout:10000,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,AIGAME_GRAPHICS_BACKEND:'deliberately-unavailable',DISPLAY:'',WAYLAND_DISPLAY:'',NODE_ENV:'production'}});
const info=invoke(['--headless-profile']);assert.equal(info.status,0,info.stderr);const profile=JSON.parse(info.stdout);assert.equal(profile.version,'headless-runtime/1');assert.deepEqual(profile.deviceOwners,[]);
for(const args of [['--headless','--run-loop'],['--headless','extra'],['--headless-profile','extra']]){const bad=invoke(args);assert.notEqual(bad.status,0);assert(bad.stderr.includes('HEADLESS_ARGUMENTS'));}
const empty=invoke(['--headless']);assert.equal(empty.status,0);assert.equal(empty.stdout,'');
const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(out,'settings'),engineVersion:'test'});
const project=manager.createProject({parentDirectory:out,name:'Headless neutral',directoryName:'project',preset:'empty-2d',initializeGit:false});manager.closeProject();cpSync('fixtures/r10/native-render-2d',project.root,{recursive:true});
const manifestPath=join(project.root,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(manifestPath));manifest.persistence='native-persistence-mailbox/1';writeFileSync(manifestPath,JSON.stringify(manifest));
const store=new PlayerSaveStore(join(out,'saves'),'fixture:n12-headless'),client=new NativeRuntimeClient({executable:exe,projectRoot:project.root,args:['--headless']});
let a,b,host,result;
try {
 a=await NativeProjectSession.open(project.root,exe,{observe:true,seed:1337,client});
 b=await NativeProjectSession.open(project.root,exe,{observe:true,seed:1337});
 const input=[[{action:'input:move',phase:'value',value:1}],[],[{action:'input:move',phase:'value',value:0}]];
 await a.advance(input);await b.advance(input);const initial=await a.checkpoint();assert.deepEqual(initial,await b.checkpoint());
 const saved=await a.savePersistent(store,'neutral');assert.equal(saved.tick,3);
 const next=[[{action:'input:move',phase:'value',value:-1}],[],[]];await a.advance(next);
 const loaded=await b.loadPersistent(store,'neutral');assert.equal(loaded.status,'loaded');await b.advance(next);assert.deepEqual(await a.checkpoint(),await b.checkpoint());
 const checkpoint=await a.checkpoint();writeFileSync(join(out,'checkpoint.json'),JSON.stringify(checkpoint,null,2)+'\n',{flag:'wx'});
 host=await NativeSessionHost.open(project.root,exe,{observe:true,seed:1337,persistence:{root:join(out,'host-saves'),gameId:'fixture:n12-headless-host'}});
 await host.advance(input);assert.deepEqual(await host.checkpoint(),initial);
 const hostSaved=await host.savePersistent('neutral');assert.equal(hostSaved.tick,3);await host.advance(next);await host.loadPersistent('neutral');await host.advance(next);assert.deepEqual(await host.checkpoint(),checkpoint);
 result={status:'PASS',profile,binarySha256,checkpointSha256:hash(JSON.stringify(checkpoint)),cases:['explicit-selection-and-EOF','conflicting-arguments-reject','same-runtime-default-and-headless-input-parity','ordinary-save-load-continuation','Studio-worker-headless-save-load-continuation'],compatibility:{source:'bound separately by native source inventory',manifestSha256:hash(readFileSync(manifestPath)),executionRevision:checkpoint.execution_revision,protocol:profile.protocol,engine:profile.engineVersion,os:profile.os,arch:profile.arch,seed:1337,ticks:6,physics:'none in this deterministic neutral fixture'},scope:'Current host only, no window/GPU/audio device; no cross-target execution or physics-bitwise qualification'};
} finally {await host?.close('retire-compiler');await a?.close();await b?.close();await client.dispose();}
assert.equal(hash(readFileSync(exe)),binarySha256);if(host)assert.deepEqual(host.residency,{worker:0,native:0,requests:0});
writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log('PASS headless',profile.os,profile.arch);
