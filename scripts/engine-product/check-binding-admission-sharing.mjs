import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const frozenPath=resolve('artifacts/engine-product/N08/binding-admission-before-4x9zlmlw/result.json'),frozen=JSON.parse(readFileSync(frozenPath,'utf8'));
const source=resolve('scripts/engine-product/check-animation-clock-sharing.mjs'),saved=frozen.sources.find(r=>r.source===source);assert(saved);assert.equal(hashFile(source),saved.sha256);
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'animation-clock-sharing','SCOPED_CLOCK_OBSERVATION_AND_ACTUAL_450TICK_PARITY_NOT_PERFORMANCE_QUALIFICATION'","'binding-admission-sharing','SCOPED_COMPLETE_BINDING_ADMISSION_AND_450TICK_PARITY_NOT_QUALIFICATION'");
replace("'artifacts/engine-product/N08/studio-engine-profile-prepared-s4blx7/prepared.json'","'artifacts/engine-product/N08/input-composed-marker-prepared-GAvyuy/prepared.json'");
replace("resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-s4blx7/fixture/mixed')","prepared.project");
replace("resolve('target/debug/game-runtime.exe')","resolve('target/release/game-runtime.exe')");
replace("  {id:'one-four-eight-materials",`  {id:'complete-admission-shared-only-for-identical-static-tuples',run(){
    const rows=[];
    for(const count of [1,4,8]){
      const f=fixture(count),observe=f.world.observe.bind(f.world);
      f.world.observe=requests=>{const result=observe(requests);for(const row of result.components)if(row.component?.component_type==='render:animation')row.component.value.skinId='skin:shared';return result;};
      const p=new NativeAnimationProjection(f.world,true);assert.equal(p.work.admittedBindings,1);
      const before=p.work.admittedBindings,values=p.withSharedClocks(f.world,()=>f.parts.map(id=>p.binding(id,f.world)));
      assert.equal(p.work.admittedBindings-before,0);for(const v of values)assert.deepEqual(v,values[0]);
      values[0].sourceHash='b'.repeat(64);values[0].state.speed.numerator=15;
      if(count>1){assert.equal(values[1].sourceHash,'a'.repeat(64));assert.equal(values[1].state.speed.numerator,1);}
      const next=p.withSharedClocks(f.world,()=>p.binding(f.parts[0],f.world));assert.equal(next.sourceHash,'a'.repeat(64));assert.equal(next.state.speed.numerator,1);
      assert.equal(p.work.admittedBindings-before,0);rows.push({parts:count,unchangedAdmissionsPerPass:0});
    }
    for(const field of ['skinId','sourcePath','sourceHash','clockObject']){
      const f=fixture(4,field==='clockObject'?2:1),observe=f.world.observe.bind(f.world);
      f.world.observe=requests=>{const result=observe(requests);for(const row of result.components)if(row.component?.component_type==='render:animation'){
        row.component.value.skinId='skin:shared';
        if(row.key.object==='part:1'&&field!=='clockObject')row.component.value[field]=field==='skinId'?'skin:other':field==='sourcePath'?'animations/other.animation.json':'b'.repeat(64);
      }return result;};
      const p=new NativeAnimationProjection(f.world,true);assert.equal(p.work.admittedBindings,2,field);
    }
    const changes={instanceId:'animation-instance:other',animationId:'animation:other',clipId:'clip:walk',simulationTicksPerSecond:30,anchorTick:4,positionTick:5,speedNumerator:2,speedDenominator:2,playing:false,loop:false};
    for(const [field,value]of Object.entries(changes)){
      const f=fixture(1),p=new NativeAnimationProjection(f.world,true),before=p.work.admittedBindings;f.alter(row=>{row.component.value[field]=value;});
      p.withSharedClocks(f.world,()=>p.binding(f.parts[0],f.world));assert.equal(p.work.admittedBindings-before,1,field);
      p.withSharedClocks(f.world,()=>p.binding(f.parts[0],f.world));assert.equal(p.work.admittedBindings-before,1,field);
    }
    const invalid=fixture(1),p=new NativeAnimationProjection(invalid.world,true);invalid.alter(row=>{row.component.value.schemaVersion='invalid';});
    for(let i=0;i<2;i++)assert.throws(()=>p.withSharedClocks(invalid.world,()=>p.binding(invalid.parts[0],invalid.world)),/ANIMATION_SCENE_BINDING_INVALID/);
    return{rows,independentFields:['skinId','sourcePath','sourceHash','clockObject'],playbackFieldsChecked:11,callerIsolation:true};
  }},
  {id:'one-four-eight-materials`);
replace("executable,'docs/development/contracts/N08-ANIMATION-CLOCK-SHARING.json'","executable,'docs/development/contracts/N08-ANIMATION-CLOCK-SHARING.json',"+[frozenPath,import.meta.filename,resolve('docs/development/contracts/N08-BINDING-ADMISSION-REUSE.json')].map(p=>JSON.stringify(p)).join(','));
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/binding-admission-check-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
