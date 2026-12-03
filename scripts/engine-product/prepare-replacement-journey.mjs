// Same neutral mixed workload; ordinary SDK save/load or scene intents only.
import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createNativePlayerPackagePreparer} from '../../studio/workspace/player-build-service.ts';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv[2];assert(['load','scene'].includes(mode));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/replacement-journey-'+mode+'-')),projectRoot=join(out,'project');
const baseline=JSON.parse(readFileSync('artifacts/engine-product/N08/studio-engine-profile-prepared-yFn6AX/prepared.json','utf8'));
for(const[path,hash]of Object.entries(baseline.projectHashes)){
 assert.equal(hashFile(path),hash);const target=join(projectRoot,path.slice(baseline.project.length+1));mkdirSync(dirname(target),{recursive:true});copyFileSync(path,target);
}
const manifestPath=join(projectRoot,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
manifest.persistence='native-persistence-mailbox/2';
const modulePath=join(projectRoot,'scripts/combined.ts'),original=readFileSync(modulePath,'utf8'),anchor='onFixedUpdate(ctx){';assert.equal(original.split(anchor).length,2);
const injection=mode==='load'?"if(ctx.tick===60)ctx.requestSave('replacement');if(ctx.tick===120)ctx.requestLoad('replacement');":"if(ctx.tick===120)ctx.requestScene('fixture:replacement');";
writeFileSync(modulePath,original.replace(anchor,anchor+'\n'+injection+'\n'));
writeFileSync(manifestPath,JSON.stringify(manifest));
if(mode==='scene'){
 const targetManifest=structuredClone(manifest);targetManifest.scene='scenes/replacement.game.json';
 targetManifest.modules.find(m=>m.source==='scripts/combined.ts').source='scripts/replacement.ts';
 const scene=JSON.parse(readFileSync(join(projectRoot,manifest.scene),'utf8'));scene.id='fixture:replacement';
 writeFileSync(join(projectRoot,targetManifest.scene),JSON.stringify(scene));
 writeFileSync(join(projectRoot,'scripts/replacement.ts'),original);
 writeFileSync(join(projectRoot,'scripts/replacement.json'),JSON.stringify(targetManifest));
 writeFileSync(join(projectRoot,'scripts/scenes.json'),JSON.stringify({version:'native-scene-catalog/1',scenes:{'fixture:replacement':{manifest:'scripts/replacement.json'}}}));
}
const project=JSON.parse(readFileSync(join(projectRoot,'project.aigame.json'),'utf8')),binary=resolve('target/release/ai-game-player.exe');
const prepared=createNativePlayerPackagePreparer({imageInspectorExecutable:binary,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')})(projectRoot,{id:project.id,name:project.name,version:'development'},manifest.scene,project.engine.version);
const packagePath=join(projectRoot,'ordinary.player.json');writeFileSync(packagePath,JSON.stringify(prepared.payload));
const hashes=Object.fromEntries([binary,packagePath,manifestPath,modulePath,import.meta.filename].map(p=>[p,hashFile(p)]));
const report={identity:'replacement-ordinary-journey/1',status:'PREPARED_NOT_RUN',mode,project:projectRoot,package:packagePath,binary,hashes,method:{frames:300,unchangedMixedObjects:1198,entry:'ordinary compiled game SDK',loadRepeatsAfterRestore:mode==='load',scope:'replacement correctness and cold phase costs; intentionally resetting ticks cannot qualify sustained60Hz'}};
writeFileSync(join(out,'prepared.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({prepared:join(out,'prepared.json')}));
