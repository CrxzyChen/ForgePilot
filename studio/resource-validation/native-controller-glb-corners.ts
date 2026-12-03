import { ProjectError } from '../contracts/project.ts';
// Only the fields consumed by this admission step; every index, count and layout
// is still checked below before binary access. This is not a second GLTF loader.
type ControllerGlbDocument = {
 asset?:{version?:unknown};
 meshes:Array<{primitives:Array<{
  mode?:unknown;indices?:unknown;attributes?:{POSITION?:unknown};
  extras?:{forgepilotVertexMapping?:{version?:unknown;vertexIds:unknown[];sourcePartId?:unknown}};
 }>} >;
 accessors:Array<{type?:unknown;componentType:number;sparse?:unknown;normalized?:unknown;count?:unknown;bufferView?:unknown;byteOffset?:unknown}>;
 bufferViews:Array<{buffer?:unknown;byteOffset?:unknown;byteLength?:unknown;byteStride?:unknown}>;
 buffers:Array<{uri?:unknown;byteLength:number}>;
};
/** Extra selected-controller mapping admission. This does not replace the mesh/material loader. */
export function nativeControllerGlbCorners(bytes: Uint8Array, expectedSourcePart?: string,expectedCorners:384|1536=384): string[] {
  function fail(): never { throw new ProjectError('NATIVE_CONTROLLER_MESH_INVALID','Invalid bounded controller mesh corner mapping.'); }
  if(expectedCorners!==384&&expectedCorners!==1536)fail();
  if (bytes.byteLength < 20 || bytes.byteLength > 64*1024*1024) fail();
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(data.getUint32(0,true)!==0x46546c67||data.getUint32(4,true)!==2||data.getUint32(8,true)!==bytes.byteLength)fail();
  let json: ControllerGlbDocument | undefined,bin: number | undefined,binLength=0;
  for(let cursor=12;cursor<bytes.byteLength;){
    if(cursor+8>bytes.byteLength)fail();
    const length=data.getUint32(cursor,true),kind=data.getUint32(cursor+4,true),start=cursor+8;
    if(length%4!==0||start+length>bytes.byteLength)fail();
    if(kind===0x4e4f534a){if(json||cursor!==12||length>4*1024*1024)fail();
      try { json=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(bytes.subarray(start,start+length))); }
      catch { fail(); }
    }else if(kind===0x004e4942){if(bin!==undefined||!json)fail();bin=start;binLength=length;}else fail();
    cursor=start+length;
  }
  if(!json||bin===undefined||json.asset?.version!=='2.0'||!Array.isArray(json.meshes)||json.meshes.length!==1
    ||!Array.isArray(json.meshes[0]?.primitives)||json.meshes[0].primitives.length!==1||!Array.isArray(json.accessors)
    ||!Array.isArray(json.bufferViews)||!Array.isArray(json.buffers)||json.buffers.length!==1||json.buffers[0].uri!==undefined
    ||!Number.isSafeInteger(json.buffers[0].byteLength)||json.buffers[0].byteLength<1||json.buffers[0].byteLength>binLength)fail();
  const document=json!,binary=bin!,primitive=document.meshes[0].primitives[0];
  if(!primitive||typeof primitive!=='object'||(primitive.mode??4)!==4)fail();
  const integer=(v:unknown,max:number):number=>{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0||v>max)fail();return v as number;};
  const accessor=(index:unknown,type:string,components:number,accepted:number[])=>{
    const a=document.accessors[integer(index,document.accessors.length-1)];
    if(!a||a.type!==type||!accepted.includes(a.componentType)||a.sparse!==undefined||a.normalized===true)fail();
    const count=integer(a.count,expectedCorners);if(count<1)fail();
    const size=a.componentType===5121?1:a.componentType===5123?2:4,v=document.bufferViews[integer(a.bufferView,document.bufferViews.length-1)];
    if(!v||v.buffer!==0)fail();
    const offset=integer(v.byteOffset??0,binLength),length=integer(v.byteLength,binLength-offset),local=integer(a.byteOffset??0,length),stride=integer(v.byteStride??size*components,252);
    if(offset+length>document.buffers[0].byteLength||stride<size*components||stride%size!==0||local%size!==0||(offset+local)%size!==0
      ||local+(count-1)*stride+size*components>length||(type==='SCALAR'&&stride!==size))fail();
    return{count,size,stride,offset:binary+offset+local,componentType:a.componentType};
  };
  const positions=accessor(primitive.attributes?.POSITION,'VEC3',3,[5126]);
  for(let i=0;i<positions.count;i++)for(let c=0;c<3;c++)if(!Number.isFinite(data.getFloat32(positions.offset+i*positions.stride+c*4,true)))fail();
  const mapping=primitive.extras?.forgepilotVertexMapping;
  if(!mapping||mapping.version!==1||!Array.isArray(mapping.vertexIds)||mapping.vertexIds.length!==positions.count
    ||(expectedSourcePart!==undefined&&mapping.sourcePartId!==expectedSourcePart))fail();
  const ids=Array.from(mapping.vertexIds,(id:unknown)=>{if(typeof id!=='string'||id.length>160||!/^vertex:[a-z0-9][a-z0-9_./-]*$/u.test(id))fail();return id as string;});
  let corners:string[];
  if(primitive.indices===undefined)corners=ids;
  else{
    const indices=accessor(primitive.indices,'SCALAR',1,[5121,5123,5125]);
    corners=Array.from({length:indices.count},(_,i)=>{const offset=indices.offset+i*indices.stride,index=indices.size===1?data.getUint8(offset):indices.size===2?data.getUint16(offset,true):data.getUint32(offset,true);
      if(index>=ids.length)fail();return ids[index]!;});
  }
  if(corners.length!==expectedCorners)fail();return corners;
}
