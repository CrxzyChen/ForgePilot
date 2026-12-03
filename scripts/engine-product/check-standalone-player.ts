import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { build } from 'esbuild';
import { createAudio2PublicFixture } from '../engine/audio2-public-fixture.ts';
import { modelPng } from '../fixtures/model-png.ts';
import { StudioGameBuildService } from '../../studio/workspace/studio-game-build-service.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const buildPath = process.argv[2]; assert(buildPath, 'Pass the current Release Player receipt');
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const release = read(buildPath); assert.equal(release.status, 'PASS'); assert.deepEqual(release.changedInputs, []);
for(const [p,h] of Object.entries({...release.hashes,...release.binaries})) assert.equal(hashFile(p),h,p);
const executable = resolve('target/release/ai-game-player.exe'); assert.equal(hashFile(executable), release.binaries[executable]);
const observerReceipt = 'artifacts/engine-functional/R16/ordinary-audio2-loopback/run-VXedZy/result.json';
const previous = read(observerReceipt), observer = Object.keys(previous.artifactHashes).find(p => p.endsWith('wasapi-loopback-observer.exe'))!;
assert(observer); assert.equal(hashFile(observer), previous.artifactHashes[observer]);
mkdirSync('artifacts/engine-product/N07', {recursive:true});
const out = mkdtempSync(resolve('artifacts/engine-product/N07/standalone-player-'));
const fixture = createAudio2PublicFixture(join(out, 'source')), root = fixture.root;
const put = (p: string, v: unknown) => writeFileSync(join(root, p), typeof v === 'string' || Buffer.isBuffer(v) ? v : JSON.stringify(v,null,2));
const main = read(join(root,'scripts/runtime.json'));
main.persistence = 'native-persistence-mailbox/2';
main.input_actions = Object.fromEntries(['ui:activate','fixture:set','fixture:change','fixture:save','fixture:load','fixture:next','fixture:back'].map(id => [id,'number']));
put('input/actions.json',{version:'input-actions/1',actions:Object.entries({'ui:activate':'Enter','fixture:set':'KeyZ','fixture:change':'KeyX','fixture:save':'KeyS','fixture:load':'KeyL','fixture:next':'KeyN','fixture:back':'KeyB'}).map(([id,key])=>({id,bindings:[key]}))});
const alternate=structuredClone(main);alternate.scene='scenes/alternate.game.json';alternate.ui.source='ui/alternate-catalog.json';
const catalog=structuredClone(fixture.catalog);catalog.documents[0].source='ui/alternate.ui.json';
const document=structuredClone(fixture.document);document.nodes.find(n=>n.id==='image')!.image={resource:'image:alternate',fit:'contain'};
document.nodes.find(n=>n.id==='title')!.text='Alternate scene';
fixture.document.nodes.find(n=>n.id==='title')!.text='Standalone Player';
put('assets/alternate.png',modelPng(16,255,16,[255,0,255]));
const resources=read(join(root,'assets/native-resources.json'));resources.resources.push({id:'image:alternate',kind:'image',projectPath:'assets/alternate.png',sourceHash:hashFile(join(root,'assets/alternate.png'))});
put('assets/native-resources.json',resources);
put('scripts/runtime.json',main);put('scripts/alternate.json',alternate);put(alternate.scene,{...fixture.scene,id:'fixture:alternate'});
put('ui/main.ui.json',fixture.document);put('ui/alternate.ui.json',document);put('ui/alternate-catalog.json',catalog);
put('scripts/scenes.json',{version:'native-scene-catalog/1',scenes:{'scene:main':{manifest:'scripts/runtime.json'},'scene:alternate':{manifest:'scripts/alternate.json'}}});
const voices=fixture.audio.voices.map((v,i)=>({id:v.id,clip:'clip:tone-'+i%4}));
put('scripts/ui-audio.ts',`import {defineSystem} from '@aigame/sdk';const voices=${JSON.stringify(voices)} as const;
export const update=defineSystem({onFixedUpdate(ctx){const s=ctx.getState() as {value:number;request:string|null}|null;const state=s??{value:13,request:null};
if(ctx.tick===0)for(const v of voices)ctx.controlAudio!({voice:v.id,control:{op:'play',clip:v.clip,looping:true}});
if(state.request&&ctx.takePersistenceResult!(state.request))state.request=null;
for(const event of ctx.inputEvents())if(event.value===1){
 if(event.action==='fixture:set'||event.action==='ui:activate')state.value=23;
 if(event.action==='fixture:change')state.value=31;
 if(event.action==='fixture:save')state.request=ctx.requestSave!('campaign');
 if(event.action==='fixture:load')ctx.requestLoad!('campaign');
 if(event.action==='fixture:next')ctx.requestScene!('scene:alternate');
 if(event.action==='fixture:back')ctx.requestScene!('scene:main');
}ctx.writeField('fixture:row-000','instance:ui','/text','VALUE '+state.value);ctx.setState(state);}});`);
const service=new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:executable,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),engineVersion:'0.4.0-preview.1'});
const built=await service.build('development');assert(built.ok);
const portable=join(out,'portable');mkdirSync(portable);cpSync(join(built.outputDirectory,'game'),join(portable,'game'),{recursive:true});
const player=join(portable,'Player.exe');copyFileSync(join(built.outputDirectory,built.executable),player);assert.equal(hashFile(player),hashFile(executable));
const files=(p:string)=>readdirSync(p,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const packagePath=join(portable,'game/player-package.json'),pkg=read(packagePath);assert.equal(pkg.sdkVersion,'game-sdk/2');
const graph=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true});
const sourceFiles=files(root).filter(p=>!p.replaceAll('\\','/').includes('/.aigame/local/'));
type WindowReport = {status: string; savedValue: number; stageHashes: Record<string,string>; loopback: unknown};
const artifacts:string[]=[];const reports:Record<string,WindowReport>={};
const sourceOffline=root+'-unavailable';for(const p of [root,sourceOffline])assert(resolve(p).startsWith(resolve(out)+sep));assert(!existsSync(sourceOffline));
await runEngineGate('N07','engine-standalone-player-closure/1','standalone-player','ACTUAL_PORTABLE_ORDINARY_AND_OBSERVED_WINDOW',[
 ...['ordinary','observed'].map(mode=>({id:'portable-'+mode+'-input-ui-audio-scenes-save-load',run(){
  const destination=join(out,mode);mkdirSync(destination);const job=join(destination,'job.json');
  writeFileSync(job,JSON.stringify({binary:player,package:packagePath,destination,mode,observer,projectId:pkg.project.id,projectName:pkg.project.name}));artifacts.push(job);
  renameSync(root,sourceOffline);
  try{assert(!existsSync(root));const args=['-X','utf8',resolve('scripts/engine-product/check-standalone-player-window.py'),job];
    const run=spawnSync('python',args,{windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024});
    const log=join(destination,'process.json');writeFileSync(log,JSON.stringify({command:['python',...args],exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));
    artifacts.push(...files(destination));assert(!run.error,run.error?.message);assert.equal(run.status,0,run.stdout+run.stderr);
    const report=read(join(destination,'result.json'));assert.equal(report.status,'PASS');reports[mode]=report;
    return{receipt:join(destination,'result.json'),sourceUnavailable:true,mode,savedValue:report.savedValue,stageHashes:report.stageHashes,endpointSignal:report.loopback};
  }finally{renameSync(sourceOffline,root);}
 }})),
 {id:'ordinary-and-observed-behavior-and-copied-package-match',run(){
  assert(reports.ordinary&&reports.observed);assert.deepEqual(reports.ordinary.stageHashes,reports.observed.stageHashes);
  assert.equal(reports.ordinary.savedValue,23);assert.equal(reports.observed.savedValue,23);
  for(const p of files(portable))assert(!/\.(ts|tsx|map)$/.test(p));
  return{identicalStages:Object.keys(reports.ordinary.stageHashes),savedValue:23,sourceRestored:existsSync(root),binarySha256:hashFile(player)};
 }},
],[import.meta.filename,'scripts/engine-product/check-standalone-player-window.py','docs/development/contracts/N07-STANDALONE-PLAYER.md',
 'scripts/engine/check-r16-mixed-player-input-window.py','scripts/engine/check-r16-mixed-player-dpi150-input-window.py','scripts/engine/audio2_loopback_observer.py','scripts/engine/owned-process-tree.py',
 buildPath,...Object.keys(release.hashes),...Object.keys(release.binaries),observer,observerReceipt,...Object.keys(graph.metafile!.inputs),...sourceFiles,...files(portable)],()=>artifacts);
