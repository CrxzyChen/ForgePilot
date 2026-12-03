import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,relative,isAbsolute} from 'node:path';
import type {RuntimeRenderSnapshot,RuntimeDrawableProjection} from '../../studio/contracts/runtime-session-protocol.ts';
import {finite,identity,inverse,multiply,point,normal,trs,transform,unit,cross,dot,direction,perspective,orthographic,shadowProjection,shadowVisibility,raster,triangle,pbr,encode,decode,type V3,type V4,type Matrix} from './software-reference-raster.ts';
type Corner={position:V3;normal:V3;semantic?:string};
type Geometry={corners:Corner[];color:V4;partId?:string;doubleSided:boolean};
type Influence={boneId:string;weight:number};
type Skin={id:string;meshResourceId:string;meshPartId:string;bindingMode?:string;bindMatrix:Matrix;bindings:{boneId:string;inverseBindMatrix:Matrix}[];vertices:{vertexId:string;influences:Influence[]}[]};
function fail(reason:string):never {throw Error('SOFTWARE_REFERENCE_SCENE_'+reason);}
const sha=(value:Uint8Array)=>createHash('sha256').update(value).digest('hex');
function asset(root:string,path:string,hash?:string){
 const target=resolve(root,path),rel=relative(resolve(root),target);if(isAbsolute(rel)||rel==='..'||rel.startsWith('..\\')||rel.startsWith('../'))fail('PATH_ESCAPE');
 const bytes=readFileSync(target);if(bytes.length>64*1024*1024)fail('ASSET_SIZE');if(hash&&sha(bytes)!==hash)fail('ASSET_HASH');return bytes;
}
/** Independent bounded decoder for the actual neutral GLB subset, not a general importer. */
export function referenceGlb(bytes:Uint8Array):Geometry {
 if(bytes.byteLength<20||bytes.byteLength>64*1024*1024)fail('GLB_SIZE');const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||view.getUint32(8,true)!==bytes.length)fail('GLB_HEADER');
 let document:any,bin=-1,binLength=0;
 for(let at=12;at<bytes.length;){if(at+8>bytes.length)fail('GLB_CHUNK');const size=view.getUint32(at,true),kind=view.getUint32(at+4,true),begin=at+8;
  if(size%4||begin+size>bytes.length)fail('GLB_CHUNK');
  if(kind===0x4e4f534a){if(document||at!==12||size>4*1024*1024)fail('GLB_JSON');document=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(bytes.subarray(begin,begin+size)));}
  else if(kind===0x004e4942){if(!document||bin>=0)fail('GLB_BINARY');bin=begin;binLength=size;}else fail('GLB_CHUNK_KIND');at=begin+size;
 }
 if(!document||bin<0||document.asset?.version!=='2.0'||document.meshes?.length!==1||document.meshes[0].primitives?.length!==1||document.buffers?.length!==1||document.buffers[0].uri||document.buffers[0].byteLength>binLength)fail('GLB_SUBSET');
 if(document.nodes?.some((n:any)=>n.matrix||n.translation||n.rotation||n.scale))fail('GLB_NODE_TRANSFORM_UNSUPPORTED');
 const primitive=document.meshes[0].primitives[0];if((primitive.mode??4)!==4||primitive.targets)fail('GLB_PRIMITIVE');
 const read=(index:unknown,components:number,integer=false)=>{
  if(!Number.isSafeInteger(index)||Number(index)<0)fail('GLB_ACCESSOR');const a=document.accessors?.[Number(index)];
  if(!a||a.sparse||a.normalized||a.type!==(['SCALAR','VEC2','VEC3','VEC4'][components-1])||!Number.isSafeInteger(a.count)||a.count<1||a.count>49152)fail('GLB_ACCESSOR');
  if(integer?![5121,5123,5125].includes(a.componentType):a.componentType!==5126)fail('GLB_COMPONENT_TYPE');
  const b=document.bufferViews?.[a.bufferView];if(!b||b.buffer!==0)fail('GLB_VIEW');
  const size=a.componentType===5121?1:a.componentType===5123?2:4,offset=b.byteOffset??0,local=a.byteOffset??0,stride=b.byteStride??size*components;
  if(![offset,local,stride,b.byteLength].every(Number.isSafeInteger)||offset<0||local<0||stride<size*components||stride%size||offset+b.byteLength>document.buffers[0].byteLength||local+(a.count-1)*stride+components*size>b.byteLength)fail('GLB_BOUNDS');
  return Array.from({length:a.count},(_,i)=>Array.from({length:components},(_,c)=>{
   const p=bin+offset+local+i*stride+c*size,n=a.componentType===5126?view.getFloat32(p,true):size===1?view.getUint8(p):size===2?view.getUint16(p,true):view.getUint32(p,true);if(!Number.isFinite(n))fail('GLB_NONFINITE');return n;
  }));
 };
 const positions=read(primitive.attributes?.POSITION,3),normals=read(primitive.attributes?.NORMAL,3);
 if(positions.length!==normals.length)fail('GLB_NORMAL_COUNT');
 const mapping=primitive.extras?.forgepilotVertexMapping;if(mapping?.version!==1||mapping.vertexIds?.length!==positions.length)fail('GLB_SEMANTIC_MAPPING');
 if(mapping.vertexIds.some((id:any)=>typeof id!=='string'||!id.startsWith('vertex:')))fail('GLB_SEMANTIC_ID');
 const indices=primitive.indices===undefined?positions.map((_,i)=>i):read(primitive.indices,1,true).map(v=>v[0]!);
 if(indices.length%3||indices.length>49152||indices.some(i=>i>=positions.length))fail('GLB_TRIANGLES');
 const material=document.materials?.[primitive.material];if(!material)fail('GLB_MATERIAL');
 const factors=material.pbrMetallicRoughness;
 if((material.alphaMode??'OPAQUE')!=='OPAQUE'||material.normalTexture||material.emissiveTexture||material.occlusionTexture||factors?.baseColorTexture||factors?.metallicRoughnessTexture||material.extensions)fail('GLB_MATERIAL_SUBSET');
 const color=factors?.baseColorFactor??[1,1,1,1];finite(color,4);if(color.some((v:number)=>v<0||v>1)||color[3]!==1)fail('GLB_COLOR');
 return {partId:mapping.sourcePartId,corners:indices.map(i=>({position:positions[i] as V3,normal:unit(normals[i] as V3),semantic:mapping.vertexIds[i]})),color:[...color] as V4,doubleSided:Boolean(material.doubleSided)};
}
export function referenceObj(text:string):Geometry {
 const positions:V3[]=[],normals:V3[]=[],corners:Corner[]=[];
 for(const line of text.split(/\r?\n/)){const [kind,...words]=line.trim().split(/\s+/);if(!kind||kind.startsWith('#'))continue;
  if(kind==='v'||kind==='vn'){if(words.length!==3)fail('OBJ_VECTOR');const v=words.map(Number) as V3;finite(v,3);(kind==='v'?positions:normals).push(v);}
  else if(kind==='f'){
   if(words.length!==3)fail('OBJ_NON_TRIANGLE');const face=words.map(word=>{const ids=word.split('/').map(Number),index=ids[0]!;
    if(!Number.isSafeInteger(index)||index<1||index>positions.length)fail('OBJ_INDEX');const n=ids.length===3?normals[ids[2]!-1]:undefined;if(ids.length>1&&!n)fail('OBJ_NORMAL_INDEX');return {position:positions[index-1]!,normal:n};});
   const ab=face[1]!.position.map((v,i)=>v-face[0]!.position[i]!) as V3,ac=face[2]!.position.map((v,i)=>v-face[0]!.position[i]!) as V3,generated=unit(cross(ab,ac));
   corners.push(...face.map(v=>({position:[...v.position] as V3,normal:v.normal?unit(v.normal):generated})));
  }else if(!['o','g','s'].includes(kind))fail('OBJ_UNSUPPORTED_FIELD');
  if(positions.length>49152||corners.length>49152)fail('OBJ_SIZE');
 }
 if(!corners.length)fail('OBJ_EMPTY');return {corners,color:[1,1,1,1],doubleSided:false};
}
const cubeText='v -.5 -.5 -.5\nv .5 -.5 -.5\nv .5 .5 -.5\nv -.5 .5 -.5\nv -.5 -.5 .5\nv .5 -.5 .5\nv .5 .5 .5\nv -.5 .5 .5\nf 1 3 2\nf 1 4 3\nf 5 6 7\nf 5 7 8\nf 1 2 6\nf 1 6 5\nf 2 3 7\nf 2 7 6\nf 3 4 8\nf 3 8 7\nf 4 1 5\nf 4 5 8\n';
type Prepared={drawable:RuntimeDrawableProjection;geometry:Geometry;corners:Corner[];base:V3;metal:number;roughness:number;doubleSided:boolean};
export function referenceScene(root:string,snapshot:RuntimeRenderSnapshot,width=1280,height=720){
 const controller=snapshot.payload.controller;if(!controller)fail('CONTROLLER_MISSING');
 const document=JSON.parse(asset(root,controller.catalog.controllerPath,controller.catalog.controllerHash).toString('utf8'));
 const profile=document.runtimeSource.deformations.morph;if(profile.partTransform!==null)fail('MORPH_PART_TRANSFORM_UNSUPPORTED');
 const targets=profile.targets.map((t:any)=>({id:t.id,deltas:new Map<string,any>(t.deltas.map((d:any)=>[d.vertexId,d]))}));
 if(targets.length!==2)fail('MORPH_TARGET_COUNT');
 const actors=new Map(controller.observation.actors.map(a=>[a.instance,a])),geometries=new Map<string,Geometry>(),sources=new Map<string,{skins:Skin[]}>(),prepared:Prepared[]=[];
 const counters={drawableCandidates:snapshot.payload.drawables.length,staticDrawables:0,animatedDrawables:0,followers:0,animatedCorners:0,preparedTriangles:0,assetReads:0};
 for(const drawable of snapshot.payload.drawables){
  if(!drawable.visible)continue;if(drawable.space!=='3d'||drawable.primitive!=='mesh3d'||!drawable.transform3d)fail('DRAWABLE_SUBSET');
  if(drawable.texture||drawable.material||drawable.constraints||drawable.morph||drawable.materialBinding?.normalTexture||drawable.materialBinding?.metallicRoughnessTexture)fail('DRAWABLE_RESOURCE_SUBSET');
  const m=drawable.worldMatrix?[...drawable.worldMatrix]:trs([...drawable.transform3d.position],[...drawable.transform3d.rotation],[...drawable.transform3d.scale]);finite(m,16);
  let geometry:Geometry;
  if(drawable.asset){
   const key=drawable.asset.projectPath;let g=geometries.get(key);
   if(!g){const bytes=asset(root,key,drawable.asset.derivedHash??drawable.asset.sourceHash);counters.assetReads++;
    g=key.endsWith('.glb')?referenceGlb(bytes):key.endsWith('.obj')?referenceObj(bytes.toString('utf8')):fail('MESH_FORMAT');geometries.set(key,g);}
   geometry=g;
  }else geometry=referenceObj(cubeText);
  let corners:Corner[];
  if(drawable.animation){
   if(drawable.animation.schemaVersion!=='1.9.0')fail('ANIMATION_VERSION');
   const binding=drawable.animation,actor=actors.get(binding.state.instanceId);if(!actor||actor.committedTick!==snapshot.tick)fail('ACTOR_TICK');
   let source=sources.get(binding.sourcePath);if(!source){source=JSON.parse(asset(root,binding.sourcePath,binding.sourceHash).toString('utf8'));sources.set(binding.sourcePath,source!);counters.assetReads++;}
   const skin=source!.skins.find(s=>s.id===binding.skinId&&s.meshResourceId===drawable.asset!.id);if(!skin||skin.meshPartId!==geometry.partId)fail('SKIN_ID');
   const inverseMesh=inverse(skin.bindMatrix),palettes=new Map(skin.bindings.map(b=>{
    const bone=actor.boneWorlds[b.boneId];if(!bone)fail('BONE_MISSING');let palette=multiply(multiply(inverseMesh,bone),b.inverseBindMatrix);
    if(skin.bindingMode!=='mesh-to-joint')palette=multiply(palette,skin.bindMatrix);return [b.boneId,palette] as const;
   }));
   const weights=new Map(skin.vertices.map(v=>[v.vertexId,v.influences]));
   corners=geometry.corners.map(c=>{
    const influences=weights.get(c.semantic!);if(!influences||!influences.length||influences.length>8)fail('SKIN_WEIGHTS');
    const blend=new Array<number>(16).fill(0);let total=0;
    for(const influence of influences){if(!Number.isFinite(influence.weight)||influence.weight<0)fail('SKIN_WEIGHT');const palette=palettes.get(influence.boneId);if(!palette)fail('SKIN_BONE');total+=influence.weight;for(let k=0;k<16;k++)blend[k]+=palette[k]!*influence.weight;}
    if(Math.abs(total-1)>1e-5)fail('SKIN_WEIGHT_SUM');
    const position=[...c.position] as V3,n=[...c.normal] as V3;
    for(const target of targets){const weight=actor.deformation!.morphWeights[target.id];if(!Number.isFinite(weight)||weight<-1||weight>1)fail('MORPH_WEIGHT');const delta=target.deltas.get(c.semantic!);if(delta)for(let k=0;k<3;k++){position[k]+=delta.position[k]*weight;n[k]+=(delta.normal?.[k]??0)*weight;}}
    const skinned=point(blend,position),skinnedNormal=normal(blend,unit(n));
    return {position:point(m,skinned),normal:normal(m,skinnedNormal),semantic:c.semantic};
   });
   counters.animatedDrawables++;counters.animatedCorners+=corners.length;
  }else {corners=geometry.corners.map(c=>({position:point(m,c.position),normal:normal(m,c.normal)}));if(drawable.objectId.startsWith('attachment:'))counters.followers++;else counters.staticDrawables++;}
  const material=drawable.materialBinding;if(!material||material.mode!=='pbr'||material.alpha!=='opaque')fail('MATERIAL_SUBSET');
  const base=geometry.color.slice(0,3).map((v,i)=>v*(drawable.tint?.[i]??1)) as V3;
  prepared.push({drawable,geometry,corners,base,metal:material.metallic,roughness:material.roughness,doubleSided:material.doubleSided});counters.preparedTriangles+=corners.length/3;
 }
 const camera=snapshot.payload.cameras.find(c=>c.primary&&c.space==='3d');if(!camera?.transform3d)fail('CAMERA');
 const cameraWorld=camera.worldMatrix?[...camera.worldMatrix]:trs([...camera.transform3d.position],[...camera.transform3d.rotation],[...camera.transform3d.scale]);
 const projection=camera.orthographicHeight===undefined?perspective(camera.verticalFovRadians!,width/height,camera.near!,camera.far!):orthographic(camera.orthographicHeight,width/height,camera.near!,camera.far!);
 const vp=multiply(projection,inverse(cameraWorld)),eye=cameraWorld.slice(12,15) as V3;
 const lights=snapshot.payload.lights.filter(l=>l.kind==='directional');if(lights.length!==1||!lights[0]!.direction||!lights[0]!.shadow)fail('DIRECTIONAL_SHADOW');
 const light=lights[0]!,settings=light.shadow!,frame=shadowProjection([...settings.center],settings.radius,[...light.direction!],settings.resolution);
 const shadow=raster(settings.resolution,settings.resolution),surface=raster(width,height,true);
 for(const model of prepared)for(let i=0;i<model.corners.length;i+=3)triangle(shadow,model.corners.slice(i,i+3).map(c=>({clip:transform(frame.matrix,[...c.position,1]),attributes:[]})),model.doubleSided,()=>{});
 const samples=surface.samples.length,linear=new Float32Array(width*height*samples*3),shadowSamples=new Float32Array(width*height*samples),foreground=new Uint8Array(width*height*samples);
 const clear=camera.clearColor!;finite(clear,4);for(let i=0;i<linear.length;i++)linear[i]=decode(clear[i%3]!);
 const points=snapshot.payload.lights.filter(l=>l.kind==='point');if(points.length!==4)fail('POINT_LIGHT_COUNT');
 const toLight=unit(light.direction!.map(v=>-v) as V3);
 for(const model of prepared)for(let i=0;i<model.corners.length;i+=3){
  triangle(surface,model.corners.slice(i,i+3).map(c=>({clip:transform(vp,[...c.position,1]),attributes:[...c.position,...c.normal]})),model.doubleSided,s=>{
   const position=s.attributes.slice(0,3) as V3,n=unit(s.attributes.slice(3,6) as V3);if(!s.front)for(let k=0;k<3;k++)n[k]*=-1;
   const view=unit(eye.map((v,k)=>v-position[k]!) as V3),visibility=shadowVisibility(shadow.depth,settings.resolution,frame.matrix,settings.bias/frame.depthSpan,position,s.dx.slice(0,3) as V3,s.dy.slice(0,3) as V3);
   const direct=pbr(model.base,model.metal,model.roughness,n,view,toLight);
   const result=model.base.map((v,k)=>(v*(1-model.metal)*(light.ambientIntensity??.22)+direct[k]!*light.intensity*visibility)*light.color[k]!) as V3;
   for(const pointLight of points){const delta=pointLight.position.map((v,k)=>v-position[k]!) as V3,distance=Math.hypot(...delta);if(distance>=pointLight.radius)continue;
    const l=distance>1e-6?delta.map(v=>v/distance) as V3:n,attenuation=(1-(distance/pointLight.radius)**4)**2/Math.max(distance*distance,1),response=pbr(model.base,model.metal,model.roughness,n,view,l);
    for(let k=0;k<3;k++)result[k]+=response[k]!*pointLight.color[k]!*pointLight.intensity*attenuation;
   }
   finite(result,3);const index=(s.y*width+s.x)*samples+s.sample;foreground[index]=1;shadowSamples[index]=1-visibility;
   for(let k=0;k<3;k++)linear[index*3+k]=decode(Math.round(Math.max(0,Math.min(1,encode(result[k]!)))*255)/255);
  });
 }
 const rgba=new Uint8Array(width*height*4),shadowMask=new Uint8Array(width*height),silhouette=new Uint8Array(width*height);
 for(let p=0;p<width*height;p++){
  for(let k=0;k<3;k++){let sum=0;for(let s=0;s<samples;s++)sum+=linear[(p*samples+s)*3+k]!;rgba[p*4+k]=Math.round(Math.max(0,Math.min(1,encode(sum/samples)))*255);}
  rgba[p*4+3]=255;let shade=0,covered=0;for(let s=0;s<samples;s++){shade+=shadowSamples[p*samples+s]!;covered+=foreground[p*samples+s]!;}
  shadowMask[p]=Math.round(shade/samples*255);silhouette[p]=Math.round(covered/samples*255);
 }
 return {width,height,rgba,shadowMask,silhouette,counters,main:surface.work,shadow:shadow.work,shadowResolution:settings.resolution};
}
