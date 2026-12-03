import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { r17Hash, r17Scene } from './r17-authoring-fixture-v4.ts';
import { readJson, hashFile, runEngineGate } from './evidence.ts';
const fixturePath=process.argv[2];assert(fixturePath);const baseline=process.argv.includes('--baseline');
const fixture=readJson<any>(fixturePath);assert.equal(fixture.version,'r17-neutral-authoring-source/4');
const base=resolve('artifacts/engine-functional/r17-selected-source-admission');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const deps=await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const rows:any[]=[];
const cases=fixture.presets.flatMap((s:any)=>['unknown-version','unknown-backend','invalid-render-value',...(s.preset==='2d'?['unsupported-navigation']:[])].map(mode=>({id:`P88-01-C2/${s.preset}/${mode}`,run(){
  for(const [p,h]of Object.entries(s.sourceHashes))assert.equal(hashFile(join(s.root,p)),h);
  const humanRoot=join(out,s.preset,mode,'human'),aiRoot=join(out,s.preset,mode,'ai');cpSync(s.root,humanRoot,{recursive:true});cpSync(s.root,aiRoot,{recursive:true});
  const h=new StudioCommandRegistry({projectRoot:humanRoot,kernelCliPath:resolve('target/debug/kernelctl.exe')}),a=new StudioCommandRegistry({projectRoot:aiRoot,kernelCliPath:resolve('target/debug/kernelctl.exe')});
  const changes=new StudioChangeSetService({projectRoot:aiRoot,kernelCliPath:resolve('target/debug/kernelctl.exe'),registry:a});
  try{let op:any;if(mode==='invalid-render-value')op={command:'scene.component.update',input:{scene:r17Scene,objectId:'fixture:paint',componentId:s.preset==='2d'?'fixture:shape':'fixture:material',data:s.preset==='2d'?{shape:'unregistered-shape'}:{texture:'image:missing'}}};else{const path='scripts/runtime.json',m=readJson<any>(join(humanRoot,path));if(mode==='unknown-version')m.version='game-project/99';if(mode==='unknown-backend')m.rendering={version:'unregistered-renderer/1'};if(mode==='unsupported-navigation')m.navigation={version:'native-scene-navigation/1',source:'assets/navigation/neutral.nav.json'};op={command:'project.file.write',input:{path,content:JSON.stringify(m,null,2)+'\n',baseHash:r17Hash(readFileSync(join(humanRoot,path)))}};}
    const before={human:workspaceFingerprint(humanRoot),ai:workspaceFingerprint(aiRoot)};let humanError:any,aiError:any;
    try{h.execute(op.command,op.input);}catch(e:any){humanError={code:e.code,message:e.message,details:e.details};}
    try{changes.prepareProposal({summary:'R17 selected source rejection',operations:[op]});}catch(e:any){aiError={code:e.code,message:e.message,details:e.details};}
    const after={human:workspaceFingerprint(humanRoot),ai:workspaceFingerprint(aiRoot)};const row={preset:s.preset,mode,input:op,before,after,humanError,aiError};rows.push(row);
    assert(humanError&&aiError,'Human commit and shared proposal materialization both must reject');assert.deepEqual(after,before);return row;
  }finally{h.dispose();a.dispose();}
}})));
const result=await runEngineGate('R17','r17-studio-ai-delivery/1','selected-source-admission',baseline?'BASELINE':'CURRENT_SHARED_AUTHORING_REJECTION_ONLY_NOT_FULL_P88_OR_ROUND_ACCEPTANCE',cases,[fixturePath,process.argv[1]!,...Object.keys(deps.metafile!.inputs),'target/debug/kernelctl.exe',...fixture.presets.flatMap((s:any)=>Object.keys(s.sourceHashes).map(p=>join(s.root,p)))],()=>{const p=join(out,'observations.json');writeFileSync(p,JSON.stringify(rows,null,2)+'\n');return[p];});
console.log(JSON.stringify({out,result:result.output,actualCases:result.report.cases.map(c=>({id:c.id,status:c.status})),formalAdmission:false}));
