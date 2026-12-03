import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createMixedShapeProject } from './mixed-shape-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-shape-color-before',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-shape-color-before/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','shape-color-before','BASELINE',[{id:'selected-rectangle-world-accepts-non-RGBA-color-before-derived-validation',async run(){
  const fixture=createMixedShapeProject(output);files.push(...fixture.files);
  fixture.put('scripts/light.ts',`import{defineSystem}from'@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){ctx.writeField('fixture:sprite-0','instance:shape2d','/color','white');}});`);
  const session=await NativeProjectSession.open(fixture.root,resolve('target/debug/game-runtime.exe'),{render:false});
  try{const result=await session.advance([[]]);assert.equal(result.failure,null);const saved=await session.checkpoint();assert.match(JSON.stringify(saved),/white/u);const p=join(output,'actual-world-write.json');writeFileSync(p,JSON.stringify({result,saved},null,2)+'\n');files.push(p);return {actualSdkTicks:1,componentColor:'white',world:'INVALID_RGBA_INSTALLED_BEFORE',derivedPresentation:'NOT_RUN_NO_RENDER_CONSUMER',formalAcceptance:'NOT_THIS_BASELINE'};}finally{await session.close();}
}}],[...nativeRuntimeEvidenceSources(),'scripts/engine/mixed-shape-project-fixture.ts','scripts/engine/check-r15-shape-color-baseline.ts','schemas/native-shape2d-component.json','target/debug/game-runtime.exe'],()=>files);
