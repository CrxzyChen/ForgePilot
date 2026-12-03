import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createSelectedRenderAnimationFixture} from './selected-render-animation-fixture.ts';
import {nativeControllerGlbCorners} from '../../studio/resource-validation/native-controller-glb-corners.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-glb-corners',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-glb-corners/run-')),files:string[]=[];
function fixture(componentType=5123,indexed=true,change?:(json:any,bin:Buffer)=>void){
  const size=componentType===5121?1:componentType===5123?2:4,count=indexed?128:384;
  const bin=Buffer.alloc(count*12+(indexed?384*size:0));
  for(let i=0;i<count;i++){bin.writeFloatLE(i%8,i*12);bin.writeFloatLE(Math.floor(i/8),i*12+4);}
  if(indexed)for(let i=0;i<384;i++){const offset=count*12+i*size,index=i%3===0?0:i%3===1?1:8;
    if(size===1)bin.writeUInt8(index,offset);else if(size===2)bin.writeUInt16LE(index,offset);else bin.writeUInt32LE(index,offset);}
  const json:any={asset:{version:'2.0'},buffers:[{byteLength:bin.length}],bufferViews:[{buffer:0,byteOffset:0,byteLength:count*12}],
    accessors:[{bufferView:0,componentType:5126,type:'VEC3',count}],meshes:[{primitives:[{attributes:{POSITION:0},mode:4,
      extras:{forgepilotVertexMapping:{version:1,partId:'part:test',sourcePartId:'part:test',vertexIds:Array.from({length:count},(_,i)=>'vertex:v'+i)}}}]}]};
  if(indexed){json.bufferViews.push({buffer:0,byteOffset:count*12,byteLength:384*size});json.accessors.push({bufferView:1,componentType,type:'SCALAR',count:384});json.meshes[0].primitives[0].indices=1;}
  change?.(json,bin);
  const text=Buffer.from(JSON.stringify(json)),padded=Buffer.alloc(Math.ceil(text.length/4)*4,32);text.copy(padded);
  const result=Buffer.alloc(12+8+padded.length+8+bin.length);result.writeUInt32LE(0x46546c67,0);result.writeUInt32LE(2,4);result.writeUInt32LE(result.length,8);
  result.writeUInt32LE(padded.length,12);result.writeUInt32LE(0x4e4f534a,16);padded.copy(result,20);const start=20+padded.length;
  result.writeUInt32LE(bin.length,start);result.writeUInt32LE(0x004e4942,start+4);bin.copy(result,start+8);return result;
}
await runEngineGate('R15','r15-render-animation/1','controller-glb-corners','COMPILER_RESOURCE_MAPPING_PREREQUISITE_NOT_ACCEPTED',[
  {id:'four-fresh-real-exported-controller-meshes-have384-semantic-corners-each',run(){
    const f=createSelectedRenderAnimationFixture(out);files.push(...f.files);
    const source=JSON.parse(readFileSync(join(f.root,'animations/source.animation.json'),'utf8'));
    const rows=source.skins.map((skin:any)=>{
      const resource=f.definition.resources.find(r=>r.id===skin.meshResourceId)!;
      const bytes=readFileSync(join(f.root,resource.projectPath)),corners=nativeControllerGlbCorners(bytes,skin.meshPartId);
      const declared=new Set(skin.vertices.map((v:any)=>v.vertexId));assert.equal(corners.length,384);assert(corners.every(id=>declared.has(id)));
      assert.throws(()=>nativeControllerGlbCorners(bytes,'part:foreign'));return{resource:resource.id,skinId:skin.id,corners:corners.length};
    });assert.equal(rows.length,4);return{rows,total:1536,scope:'Actual fresh authored/exported files; extra mapping admission only, not full controller compiler.'};
  }},
  {id:'unsigned8-16-32-indices-and-direct-corners-preserve-order-and-seam-identities',run(){
    for(const component of [5121,5123,5125])assert.deepEqual(nativeControllerGlbCorners(fixture(component)),Array.from({length:384},(_,i)=>'vertex:v'+(i%3===0?0:i%3===1?1:8)));
    assert.deepEqual(nativeControllerGlbCorners(fixture(5123,false)),Array.from({length:384},(_,i)=>'vertex:v'+i));return{indexVariants:3,indexless:true};
  }},
  {id:'actual-binary-layout-accessor-count-nonfinite-and-semantic-mapping-negatives-reject',run(){
    const changes:Array<(j:any,b:Buffer)=>void>=[j=>{j.asset.version='future'},j=>{j.buffers[0].uri='outside.bin'},j=>{j.accessors[0].count=385},j=>{j.accessors[1].count=383},
      j=>{j.accessors[0].sparse={count:1}},j=>{j.bufferViews[1].byteOffset++},j=>{j.bufferViews[1].byteLength=2},j=>{j.bufferViews[1].buffer=1},
      j=>{j.accessors[0].normalized=true},j=>{j.accessors[0].type='SCALAR'},j=>{j.meshes[0].primitives[0].mode=0},j=>{j.meshes[0].primitives[0].extras.forgepilotVertexMapping.vertexIds.pop()},
      j=>{j.meshes[0].primitives[0].extras.forgepilotVertexMapping.vertexIds[0]='index:0'},(_j,b)=>{b.writeFloatLE(NaN,0)},(_j,b)=>{b.writeUInt16LE(200,128*12)}];
    for(const change of changes)assert.throws(()=>nativeControllerGlbCorners(fixture(5123,true,change)),(e:any)=>e.code==='NATIVE_CONTROLLER_MESH_INVALID');
    const bytes=fixture(),badHeader=Buffer.from(bytes);badHeader.writeUInt32LE(bytes.length-1,8);assert.throws(()=>nativeControllerGlbCorners(badHeader));assert.throws(()=>nativeControllerGlbCorners(bytes.subarray(0,bytes.length-1)));
    const jsonError=Buffer.from(bytes);jsonError[20]=0xff;assert.throws(()=>nativeControllerGlbCorners(jsonError),(e:any)=>e.code==='NATIVE_CONTROLLER_MESH_INVALID');
    const before=Buffer.from(bytes);nativeControllerGlbCorners(bytes);assert.deepEqual(bytes,before);return{negativeCases:18,inputsPreserved:true,fullControllerSelection:'UNAVAILABLE'};
  }}
],['scripts/engine/check-r15-controller-glb-corners.ts','scripts/engine/evidence.ts','scripts/engine/selected-render-animation-fixture.ts','scripts/engine/render-animation-fixture.ts',
  'studio/resource-validation/native-controller-glb-corners.ts','docs/design/R15-CONTROLLER-PROJECT-ADMISSION-CONTRACT.json'],()=>files);
