import assert from 'node:assert/strict';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const baseline=process.argv.includes('--baseline');
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',fixture=readJson(fixturePath);
const contract='docs/design/R17-ANIMATION-CLOCK-AUTHORING-v1.json';
const base=resolve('artifacts/engine-functional/r17-animation-clock-authoring');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,baseline?'baseline-':'checks-'));
const inputs=new Set([process.argv[1],fixturePath,contract,process.execPath,'schemas/animation-instance.schema.json','crates/engine-runtime/src/native_execution/animation_clock.rs']),artifacts=[],cases=[];
const dependencies=await build({entryPoints:['studio/workspace/studio-command-registry.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});Object.keys(dependencies.metafile.inputs).forEach(p=>inputs.add(p));
const history=root=>existsSync(join(root,'.aigame/local/workspace-history.json'))?readJson(join(root,'.aigame/local/workspace-history.json')).entries:[];
const invalid=[{speedDenominator:0},{speedDenominator:1001},{speedDenominator:1.5},{speedNumerator:-1},{speedNumerator:16001},{speedNumerator:0.5},{speedNumerator:17,speedDenominator:1},{anchorTick:-1},{anchorTick:0.5},{anchorTick:9007199254740992},{simulationTicksPerSecond:0},{simulationTicksPerSecond:48001},{simulationTicksPerSecond:1.5},{positionTick:-1},{positionTick:9007199254740992},{schemaVersion:'2.0.0'},{instanceId:'wrong:clock'},{animationId:'no-colon'},{clipId:'no-colon'}];
for(const seed of fixture.presets){
 for(const [kind,patches]of [['update',invalid],['add',[{speedDenominator:0}]],...(!baseline?[['valid',[{speedNumerator:0,speedDenominator:1,positionTick:0.5},{speedNumerator:16000,speedDenominator:1000},{speedNumerator:3,speedDenominator:4}]]]:[])]){
  const root=join(out,seed.preset,kind,'project');for(const[p,h]of Object.entries(seed.sourceHashes)){const from=join(seed.root,p);assert.equal(hashFile(from),h);inputs.add(from);const to=join(root,p);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);}
  cases.push({id:seed.preset+'-'+kind,run(){const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe')});const path=join(root,'scenes/main.game.json'),rows=[];try{
   for(const data of patches){const before=hashFile(path),count=history(root).length;let outcome;try{registry.execute(kind==='add'?'scene.component.add':'scene.component.update',{scene:'scenes/main.game.json',objectId:kind==='add'?'fixture:root':'fixture:animation',componentId:'fixture:clock',type:'animation:clock',data});outcome={accepted:true};}catch(e){outcome={accepted:false,code:e.code,message:e.message,details:e.details};}rows.push({data,outcome,before,after:hashFile(path),historyBefore:count,historyAfter:history(root).length});}
   const receipt=join(dirname(root),'observations.json');writeFileSync(receipt,JSON.stringify(rows,null,2)+'\n');artifacts.push(receipt,path);if(existsSync(join(root,'.aigame/local/workspace-history.json')))artifacts.push(join(root,'.aigame/local/workspace-history.json'));
   for(const row of rows){if(kind==='valid'){assert(row.outcome.accepted,JSON.stringify(row));assert.equal(row.historyAfter,row.historyBefore+1);}else{assert.equal(row.outcome.code,'NATIVE_ANIMATION_CLOCK_INVALID',JSON.stringify(row));assert.equal(row.after,row.before);assert.equal(row.historyAfter,row.historyBefore);}}
   return{checked:rows.length,invalidRejected:kind!=='valid',sourceProtected:kind!=='valid'};
  }finally{registry.dispose();}}});
 }
}
await runEngineGate('R17','r17-studio-ai-delivery/1','animation-clock-authoring',baseline?'BASELINE':'SCOPED',cases,[...inputs],()=>artifacts);console.log(JSON.stringify({out,baseline}));
