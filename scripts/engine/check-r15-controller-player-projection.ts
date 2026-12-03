import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {controllerPlayerFixture} from './controller-player-fixture.ts';
import {createControllerAlternateSceneFixture} from './controller-alternate-scene-fixture.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {copyNativeControllerRender} from '../../studio/resource-validation/native-controller-render.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {rustInputs} from '../r10/architecture-rust-regression.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-player-projection',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-projection/run-')),files:string[]=[],player=resolve('target/debug/ai-game-player.exe');
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-player-projection.ts'],bundle:true,platform:'node',format:'esm',packages:'external',
  write:false,metafile:true,logLevel:'silent'});
const save=(name:string,value:unknown)=>{const path=join(out,name+'.json');writeFileSync(path,JSON.stringify(value,null,2));files.push(path);return path;};
let f:ReturnType<typeof createControllerProjectFixture>,pkg:ReturnType<typeof controllerPlayerFixture>;
function observe(name:string,input:unknown,ticks:number,root=f.root){
  const path=join(root,'projection-'+name+'.json');writeFileSync(path,JSON.stringify(input));files.push(path);
  const result=join(out,'observed-'+name+'.json'),request=save('request-'+name,{ticks});
  const child=spawnSync(player,['--package',path,'--observe-runtime',result,'--request',request],{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});
  const raw=save('process-'+name,{exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr});assert(!child.error);
  if(child.status===0)files.push(result);return{child,raw,result};
}
function equivalent(a:any,b:any,path='pose'){
  if(typeof a==='number'&&typeof b==='number'){assert(Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b)),path+': '+a+' != '+b);return;}
  if(Array.isArray(a)){assert(Array.isArray(b));assert.equal(a.length,b.length,path);a.forEach((v,i)=>equivalent(v,b[i],path+'.'+i));return;}
  if(a&&typeof a==='object'){assert(b&&typeof b==='object');assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort(),path);for(const k of Object.keys(a))equivalent(a[k],b[k],path+'.'+k);return;}
  assert.equal(a,b,path);
}
await runEngineGate('R15','r15-render-animation/1','controller-player-projection','ACTUAL_INDEPENDENT_PLAYER_CORE_POSE_CONSUMPTION_INTERNAL_WINDOW_NOT_INSTALLED',[
  {id:'fresh-full-source7-independent-player600tick-packets-equal-normal-studio-committed-poses',async run(){
    f=createControllerProjectFixture(out);pkg=controllerPlayerFixture(f);
    const host=await NativeProjectSession.open(f.root,resolve('target/debug/game-runtime.exe'),{render:true}),ticks=[0,121,135,241,300,301,331,421,480,600],frames=new Map<number,any>();
    try{frames.set(0,host.renderSnapshot(1,0)!.payload.controller);for(let tick=1;tick<=600;tick++){assert.equal((await host.advance([[]])).failure,null);
      if(ticks.includes(tick))frames.set(tick,structuredClone(host.renderSnapshot(1,tick)!.payload.controller));}}
    finally{await host.close();}
    const rows=[];
    for(const tick of ticks){const {child,raw,result}=observe('tick-'+tick,pkg,tick);assert.equal(child.status,0,child.stdout+child.stderr);
      const actual=JSON.parse(readFileSync(result,'utf8'));assert.equal(actual.backend,'game-runtime');assert.equal(actual.tick,tick);
      const packet=copyNativeControllerRender(actual.renderSnapshot.payload.controller);assert.equal(packet.observation.actors.length,32);
      assert.equal(packet.observation.session,actual.renderSnapshot.sessionId);assert.equal(packet.observation.tick,tick);
      assert.equal(actual.renderSnapshot.payload.drawables.filter((d:any)=>d.animation).length,128);
      equivalent(packet.catalog,frames.get(tick).catalog,'catalog');equivalent(packet.observation.actors,frames.get(tick).observation.actors,'actors');
      rows.push({tick,actors:32,raw,result});
    }
    files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
    return{rows,actualSource7Actors:32,comparedActorSnapshots:320,journeyTicks:600,scope:'Independent Player process consumes Core DTOs from embedded Runtime. Actual cold byte and numeric/private GPU stages have separate evidence; normal residency/window/save480restore not installed or qualified.'};
  }},
  {id:'explicit13-foreign-missing-null-and-late-part-metadata-reject-before-first-tick',run(){
    assert(f);const rows=[];
    for(let mode=0;mode<12;mode++){
      const input:any=structuredClone(pkg),n=input.runtime.native;
      if(mode===0)delete n.controller;if(mode===1)n.controller=null;if(mode===2)n.version='native-player/11';if(mode===3)n.controller.extra=true;
      if(mode===4)n.controller.catalog.parts[3].firstCorner=0;if(mode===5)n.controller.catalog.parts[3].skinId=n.controller.catalog.parts[0].skinId;
      if(mode===6)n.controller.catalog.poseSourceHash='f'.repeat(64);if(mode===7)n.controller.catalog.constraintHash='f'.repeat(64);
      if(mode===8)n.controller.catalog.morphHash='f'.repeat(64);if(mode===9)n.controller.catalog.baseHash='f'.repeat(64);
      if(mode===10)n.controller.catalog.parts[3].sourceHash='f'.repeat(64);if(mode===11)n.controller.catalog.parts[3].animationPath='animations/../outside.json';
      const {child,raw}=observe('negative-'+mode,input,1);assert.notEqual(child.status,0);
      assert.match(child.stdout+child.stderr,/NATIVE_CONTROLLER_PLAYER_(?:INVALID|SELECTION_REQUIRED)/u);rows.push({mode,raw});
    }return{rows,actualRejectedProcesses:12,committedTicksBeforeRejection:0};
  }},
  {id:'normal-package-and-window-remain-unavailable-original-assertions-and-private-atomic-dto-checks',run(){
    assert.throws(()=>prepareNativePlayerPackage(f.root,{id:'fixture:r15-controller-player',name:'Controller Player',version:'1'},f.manifest.scene,'0.4.0-preview.1'),
      (e:any)=>e.code==='NATIVE_CONTROLLER_PLAYER_UNAVAILABLE');
    const path=join(f.root,'window13.json');writeFileSync(path,JSON.stringify(pkg));files.push(path);
    const child=spawnSync(player,['--package',path,'--smoke','1'],{encoding:'utf8',windowsHide:true,timeout:30000});save('window-rejection',{exit:child.status,stdout:child.stdout,stderr:child.stderr});
    assert.notEqual(child.status,0);assert.match(child.stdout+child.stderr,/NATIVE_CONTROLLER_PLAYER_WINDOW_UNAVAILABLE/u);
    const args=['test','--locked','-p','ai-game-player','--bin','ai-game-player','native_controller_projection::tests::','--','--test-threads=1'];
    const rust=spawnSync('cargo',args,{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:4*1024*1024});const raw=save('rust',{command:['cargo',...args],exit:rust.status,error:rust.error?.message,stdout:rust.stdout,stderr:rust.stderr});
    assert(!rust.error);assert.equal(rust.status,0,rust.stdout+rust.stderr);
    const expected=['exact_catalog_rejects_paths_pins_unknown_fields_and_late_partition','full_source_requires_exact_explicit_version_and_null_never_grants_sampling','late_pose_failure_retains_whole_previous_owned_packet'];
    const cases=[...rust.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m=>({id:m[1],status:m[2]}));
    assert.equal(cases.length,3);assert(cases.every(c=>c.status==='ok'));assert.deepEqual(cases.map(c=>c.id).sort(),expected.map(id=>'native_controller_projection::tests::'+id).sort());
    return{raw,cases,compiler:'EXPLICIT_UNAVAILABLE',ordinaryWindow:'EXPLICIT_UNAVAILABLE',wholePlayer:'NOT_INSTALLED',formalP82_02:'NOT_RUN'};
  }},
  {id:'explicit14-cold-catalog-keeps-basic-and-full-scenes-distinct-and-rejects-malformed-unused-full-metadata',run(){
    const a=createControllerAlternateSceneFixture(out),basic=prepareNativeProjectDefinition(a.root),full=prepareNativeProjectDefinition(a.root,'scripts/controller-runtime.json');
    const fullPackage=controllerPlayerFixture({...a,definition:full});
    const basicBundle={version:'native-player/11',program:basic.command,resources:basic.resources,rendering:basic.rendering};
    const catalog={'fixture:basic':{native:basicBundle,scene:basic.scene},'fixture:controller':{native:fullPackage.runtime.native,scene:full.scene}};
    for(const controller of [false,true]){
      const input:any=structuredClone(fullPackage);input.scene=controller?full.scene:basic.scene;
      input.runtime.native={...(controller?fullPackage.runtime.native:basicBundle),version:'native-player/14',scene_catalog:catalog};
      const {child,result}=observe('catalog-'+controller,input,0,a.root);assert.equal(child.status,0,child.stdout+child.stderr);
      const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.renderSnapshot.payload.activeSceneId,input.scene.id);
      assert.equal(Boolean(r.renderSnapshot.payload.controller),controller);
      if(controller)assert.equal(copyNativeControllerRender(r.renderSnapshot.payload.controller).observation.actors.length,32);
    }
    let rejected=0;
    for(let mode=0;mode<4;mode++){
      const input:any=structuredClone(fullPackage);input.scene=basic.scene;input.runtime.native={...basicBundle,version:'native-player/14',scene_catalog:structuredClone(catalog)};
      const hidden=input.runtime.native.scene_catalog['fixture:controller'].native;
      if(mode===0)delete hidden.controller;if(mode===1)hidden.version='native-player/11';
      if(mode===2)hidden.controller.catalog.parts[3].sourceHash='f'.repeat(64);if(mode===3)hidden.controller.extra=true;
      const {child}=observe('catalog-negative-'+mode,input,0,a.root);assert.notEqual(child.status,0);
      assert.match(child.stdout+child.stderr,/NATIVE_CONTROLLER_PLAYER_(?:INVALID|SELECTION_REQUIRED)/u);rejected++;
    }
    files.push(...readdirSync(a.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
    return{actualColdSceneCatalogs:2,unusedFullMetadataRejected:rejected,scenes:['basic','full'],actualSceneSwitch:'NOT_RUN',normalWindow:'NOT_INSTALLED',formalP82_02:'NOT_RUN'};
  }}
],['scripts/engine/check-r15-controller-player-projection.ts','scripts/engine/controller-player-fixture.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),
  ...rustInputs(),player,'target/debug/game-runtime.exe','docs/design/R15-CONTROLLER-PLAYER-CONTRACT.json'],()=>files);
