import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {animationResourceKey} from '../../studio/electron/renderer/animation-resource-loader.ts';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-animation-key-catalog-prototype',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-animation-key-catalog-prototype/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','animation-key-catalog-prototype','OFFLINE_FULL_CANONICAL_KEY_PROTO_NOT_DEFAULT_QUALIFICATION',[
 {id:'actual128drawables-canonical-full-key-byte-identity-and-three-paired120warm600sample-index-cost',async run(){
  const f=createControllerPerformanceProjectFixture(out),host=await NativeProjectSession.open(f.root,resolve('target/release/game-runtime.exe'),{render:true});
  let frame;try{await host.advance([[]]);frame=host.renderSnapshot(1,1)!;}finally{await host.close();}
  const catalog=frame.payload.controller!.catalog,targets=frame.payload.drawables.filter(d=>d.animation).map(d=>({resourceId:d.asset!.id,expectedArtifactHash:d.asset!.derivedHash??d.asset!.sourceHash,binding:d.animation!,controller:catalog,morph:d.morph,constraints:d.constraints,animationLod:d.animationLod,boneLod:d.boneLod}));assert.equal(targets.length,128);
  const encoded=JSON.stringify(catalog);
  // This frozen controller fixture has the selected1.9 key shape. The
  // prototype preserves every serialized field, not a shortened identifier.
  const fast=(t:typeof targets[number])=>JSON.stringify([t.resourceId,t.expectedArtifactHash,t.binding.sourcePath,t.binding.descriptorPath]).slice(0,-1)+','+encoded+','+JSON.stringify(['selected-residency/1.9.0',(t.binding as any).sourceHash,(t.binding as any).skinId,t.morph??null,t.animationLod??null,t.boneLod??null,null,t.constraints?[t.constraints.constraintPath,t.constraints.constraintHash,t.constraints.sourceHash]:null]).slice(1);
  const keys=targets.map(animationResourceKey);targets.forEach((t,i)=>assert.equal(fast(t),keys[i]));
  const rows=[];let observed=0;const pc=(v:number[])=>v.sort((a,b)=>a-b)[Math.ceil(v.length*.95)-1];
  for(let repetition=0;repetition<3;repetition++)for(const mode of (repetition%2?['cached','original']:['original','cached'])){const times=[];for(let tick=0;tick<720;tick++){const start=performance.now();for(let pass=0;pass<3;pass++)for(let i=0;i<targets.length;i++){const key=mode==='original'?animationResourceKey(targets[i]!):fast(targets[i]!);observed+=key.length;}if(tick>=120)times.push(performance.now()-start);}rows.push({repetition,mode,warm:120,samples:600,keysPerFrame:384,meanMs:times.reduce((n,v)=>n+v,0)/times.length,p95Ms:pc(times)});}
  assert(observed>0);const raw=join(out,'measurements.json');writeFileSync(raw,JSON.stringify({catalogChars:encoded.length,rows,keys,sameBytes:true,actualDefaultInputQualification:'NOT_RUN'},null,2));files.push(raw,...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{raw,catalogChars:encoded.length,rows,canonicalKeys:128,sameBytes:true,scope:'Offline Node index construction only; reused validated catalog serialization prototype; no installed source changes or default viewport budget proof.'};
 }}
],['scripts/engine/check-r15-animation-key-catalog-prototype.ts','studio/electron/renderer/animation-resource-loader.ts','studio/resource-validation/native-controller-render.ts','target/release/game-runtime.exe','scripts/engine/controller-performance-project-fixture.ts'],()=>files);
