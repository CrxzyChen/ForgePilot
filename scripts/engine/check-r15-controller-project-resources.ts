import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {prepareNativeControllerResources} from '../../studio/compiler/native-controller-resources.ts';
import {createControllerProjectResourceFixture,controllerSha} from './controller-project-resource-fixture.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-project-resources',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-project-resources/run-')),files:string[]=[];
let f:ReturnType<typeof createControllerProjectResourceFixture>;
function options(){return{controllerPath:'animations/controllers.json',controllerHash:f.controllerHash,documentText:f.documentText,clocks:f.clocks,
  skins:f.definition.command.components,resources:f.definition.resources,
  read:(p:string,limit:number)=>{const bytes=readFileSync(join(f.root,p));assert(bytes.length<=limit);return bytes.toString('utf8');},
  readBytes:(p:string,limit:number)=>{const bytes=readFileSync(join(f.root,p));assert(bytes.length<=limit);return bytes;}};}
function changed(document:any){const text=JSON.stringify(document);return{...options(),documentText:text,controllerHash:controllerSha(text)};}
const rejects=(fn:()=>unknown)=>assert.throws(fn,(e:any)=>['NATIVE_CONTROLLER_RESOURCE_INVALID','NATIVE_CONTROLLER_MESH_INVALID'].includes(e.code));
await runEngineGate('R15','r15-render-animation/1','controller-project-resources','COMPILER_RESOURCE_CLOSURE_PARTIAL_NOT_ACCEPTED',[
  {id:'fresh32actor-four-real-glb1536corner-source-skeleton-and-authored-base-byte-closure',run(){
    f=createControllerProjectResourceFixture(out);const result=prepareNativeControllerResources(options());
    assert.equal(result.runtimeSource.version,'native-animation-clocks/7');assert.equal(result.catalog.parts.length,4);
    assert.equal(result.scope,'RESOURCE_CLOSURE_VERIFIED_RUNTIME_AND_HOST_ADMISSION_REQUIRED');
    assert.deepEqual(result.work,{baseReads:1,animationReads:1,meshReads:4,coldBytes:Buffer.byteLength(readFileSync(join(f.root,'animations/source.animation.json'),'utf8'))
      +result.catalog.parts.reduce((n,p)=>n+readFileSync(join(f.root,f.definition.resources.find(r=>r.id===p.resource)!.projectPath)).length,0)});
    result.catalog.parts.forEach((p,i)=>{assert.equal(p.firstCorner,i*384);assert.equal(p.cornerCount,384);});
    result.runtimeSource.bindings=[];assert.equal(f.document.runtimeSource.bindings.length,32);
    const raw=join(out,'closure.json');writeFileSync(raw,JSON.stringify({...result,runtimeSource:undefined},null,2));files.push(raw);
    files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
    return{raw,actors:32,parts:4,actualCorners:1536,work:result.work,runtimeAdmission:'NOT_RUN',studio:'UNAVAILABLE',player:'UNAVAILABLE'};
  }},
  {id:'wrong-hash-version-path-catalog-actor-skeleton-and-profile-pin-negatives-reject',run(){
    const changes:Array<(d:any)=>void>=[d=>{d.version='future'},d=>{d.extra=true},d=>{delete d.base},d=>{d.base.path='../outside.json'},
      d=>{d.base.hash='a'.repeat(64)},d=>{d.runtimeSource.version='native-animation-clocks/6'},d=>{d.runtimeSource.catalog[0].clips[0].duration_ticks++},
      d=>{d.runtimeSource.bindings.pop()},d=>{d.runtimeSource.deformations.constraints.poseSourceHash='b'.repeat(64)},
      d=>{d.runtimeSource.deformations.constraints.receiverBones[1].pose.translation[0]=.25},d=>{d.runtimeSource.deformations.morph.cornerIds[0]='vertex:foreign'},
      d=>{d.runtimeSource.deformations.morph.cornerIds.pop()},d=>{d.runtimeSource.skins=[]}];
    for(const change of changes){const d=structuredClone(f.document);change(d);rejects(()=>prepareNativeControllerResources(changed(d)));}
    rejects(()=>prepareNativeControllerResources({...options(),controllerHash:'a'.repeat(64)}));
    const missing=structuredClone(f.definition.command.components);missing.splice(missing.findIndex(([,c])=>c.component_type==='render:animation'),1);
    rejects(()=>prepareNativeControllerResources({...options(),skins:missing}));
    const duplicate=structuredClone(f.definition.command.components),rows=duplicate.filter(([,c])=>c.component_type==='render:animation'&&c.value.skinId===f.source.skins[0].id);
    rows[1]![1].value.clockObject=rows[0]![1].value.clockObject;rejects(()=>prepareNativeControllerResources({...options(),skins:duplicate}));
    return{negativeCases:16,structuredResourceRejections:true};
  }},
  {id:'actual-file-drift-and-rehashed-base-metadata-cannot-hide-foreign-semantic-geometry',run(){
    const original=options();let rejected=0;
    for(const suffix of ['controller-base.json','source.animation.json']){
      rejects(()=>prepareNativeControllerResources({...original,read:(p,l)=>original.read(p,l)+(p.endsWith(suffix)?' ':'')}));rejected++;
    }
    const meshPath=f.definition.resources.find(r=>r.id===f.base.parts[0].resource)!.projectPath;
    rejects(()=>prepareNativeControllerResources({...original,readBytes:(p,l)=>{const b=Buffer.from(original.readBytes(p,l));if(p===meshPath)b[b.length-1]^=1;return b;}}));rejected++;
    for(let mode=0;mode<5;mode++){
      const base=structuredClone(f.base),d=structuredClone(f.document);
      if(mode===0)base.parts[1]=base.parts[0];if(mode===1)base.parts[0].cornerIds[0]='vertex:foreign';
      if(mode===2)base.parts[0].sourceHash='a'.repeat(64);if(mode===3)base.parts[0].skinId='skin:foreign';if(mode===4)(base.parts[0] as any).extra=1;
      const text=JSON.stringify(base),hash=controllerSha(text);d.base.hash=hash;d.runtimeSource.deformations.morph.baseSourceHash=hash;
      rejects(()=>prepareNativeControllerResources({...changed(d),read:(p,l)=>p===d.base.path?text:original.read(p,l)}));rejected++;
    }
    assert.equal(rejected,8);return{negativeCases:rejected,actualByteDrift:true,rehashedFalseBaseStillRejected:true,parentP82_02:'NOT_RUN'};
  }}
],['scripts/engine/check-r15-controller-project-resources.ts','scripts/engine/controller-project-resource-fixture.ts','scripts/engine/selected-render-animation-fixture.ts',
  'scripts/engine/render-animation-fixture.ts','scripts/engine/evidence.ts','studio/compiler/native-controller-resources.ts','studio/contracts/native-controller-resources.ts',
  'studio/resource-validation/native-controller-glb-corners.ts','studio/resource-validation/animation-source.ts','docs/design/R15-CONTROLLER-PROJECT-ADMISSION-CONTRACT.json'],()=>files);
