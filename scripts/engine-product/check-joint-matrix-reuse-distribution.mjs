import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {animationGpuPacket} from '../../studio/animation/animation-gpu-packet.ts';
import {hashFile} from '../engine/evidence.ts';
const prepared=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-LJknOF/prepared.json'),p=JSON.parse(readFileSync(prepared,'utf8'));
const path=join(p.project,'animations/source.animation.json');assert.equal(hashFile(path),p.projectHashes[path]);
const source=JSON.parse(readFileSync(path,'utf8'));
let vertices=0,original=0,first=0,last=0;const firstHistogram={},lastHistogram={};
for(const skin of source.skins){
 const rows=skin.vertices.map(v=>({vertexId:v.vertexId,position:[0,0,0],normal:[0,1,0],outlineNormal:[0,1,0],tangent:[1,0,0,1],uv:[0,0]}));
 const packet=animationGpuPacket(source,skin.id,rows),view=new DataView(packet.vertexBytes.buffer);
 for(let i=0;i<packet.vertexCount;i++){
  const ids=Array.from({length:8},(_,j)=>view.getUint32(i*128+(j<4?64:96)+(j%4)*4,true));
  const a=1+ids.slice(1).filter(id=>id!==ids[0]).length,b=1+ids.slice(0,7).filter(id=>id!==ids[7]).length;
  original+=8;first+=a;last+=b;vertices++;firstHistogram[a]=(firstHistogram[a]??0)+1;lastHistogram[b]=(lastHistogram[b]??0)+1;
 }
}
assert.equal(vertices,1536);assert.equal(original,12288);assert.equal(first,11616);assert.equal(last,2976);
const deps=await build({entryPoints:['studio/animation/animation-gpu-packet.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const files=[import.meta.filename,prepared,path,...Object.keys(deps.metafile.inputs)],out=mkdtempSync(resolve('artifacts/engine-product/N08/joint-matrix-reuse-distribution-'));
const report={identity:'n08-joint-matrix-reuse-distribution/1',status:'ACTUAL_AUTHORED_INFLUENCES_PACKED',vertices,original,first,last,firstHistogram,lastHistogram,
 scope:'Exact authored semantic influence IDs/weights through production animationGpuPacket. Placeholder unit geometry only because this counts packed joint slots, not output positions or GPU performance. Shader/compiler work and ordinary performance remain separately measured.',hashes:Object.fromEntries(files.map(p=>[p,hashFile(p)]))};
const result=join(out,'result.json');writeFileSync(result,JSON.stringify(report,null,2));console.log(JSON.stringify({result,...report}));
