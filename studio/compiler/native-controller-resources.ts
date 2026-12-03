import type { NativeResourcePreparationCostObserver } from './native-resource-preparation-cost.ts';
import {createHash} from 'node:crypto';
import type {NativeAnimationSource,NativeOpenCommand} from '../contracts/compiled-project.ts';
import type {NativeControllerResourceCatalog} from '../contracts/native-controller-resources.ts';
import type {RuntimeAssetReference} from '../contracts/runtime-session-protocol.ts';
import {ProjectError} from '../contracts/project.ts';
import {parseAnimationSource} from '../resource-validation/animation-source.ts';
import {nativeControllerGlbCorners} from '../resource-validation/native-controller-glb-corners.ts';
import {nativeControllerPartition} from '../resource-validation/native-controller-partition.ts';
import {copyNativeControllerAttachments} from '../resource-validation/native-controller-attachments.ts';
import {ANIMATION_RESOURCE_SAFETY} from '../contracts/animation-resource-safety.ts';
function fail(message:string):never {throw new ProjectError('NATIVE_CONTROLLER_RESOURCE_INVALID',message);}
function record(v:unknown,fields:string[]):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v))fail('Expected controller resource record.');
  const r=v as Record<string,unknown>;
  if(Object.keys(r).length!==fields.length||fields.some(k=>!Object.hasOwn(r,k)))fail('Unknown or missing controller resource fields.');return r;
}
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&v.length<=160&&/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
function path(v:unknown):string{
  if(typeof v!=='string'||v.length>240||!/^animations\/[a-zA-Z0-9_./-]+\.json$/u.test(v)||v.split('/').some(p=>!p||p==='.'||p==='..'))fail('Invalid controller resource path.');return v;
}
const sha=(v:string|Uint8Array)=>createHash('sha256').update(v).digest('hex');
function canonical(v:unknown):unknown{
  if(Array.isArray(v))return v.map(canonical);
  if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,canonical(v)]));return v;
}
const canonicalText=(v:unknown)=>JSON.stringify(canonical(v));
function parsed(text:string,limit:number){
  if(Buffer.byteLength(text)>limit)fail('Controller resource byte budget.');try{return JSON.parse(text) as unknown;}catch{fail('Malformed controller resource JSON.');}
}
/** Verify authored resource closure. NativeProgram.open still owns full graph/state/body admission. */
export function prepareNativeControllerResources(options:{
  controllerPath:string;controllerHash:string;documentText:string;clocks:NativeAnimationSource;
  skins:NativeOpenCommand['components'];resources:readonly RuntimeAssetReference[];
  read:(path:string,limit:number)=>string;readBytes:(path:string,limit:number)=>Uint8Array;
  preparationCost?: NativeResourcePreparationCostObserver;
}){
  const {clocks,skins,resources,read,readBytes}=options,controllerPath=path(options.controllerPath);
  if(!hash(options.controllerHash)||sha(options.documentText)!==options.controllerHash)fail('Controller document hash differs.');
  const raw=parsed(options.documentText,4*1024*1024) as Record<string,unknown>;
  const attached=raw?.version==='native-animation-controller/2';
  const document=record(raw,['version','runtimeSource','base',...(attached?['attachments']:[])]);
  if(!attached&&document.version!=='native-animation-controller/1')fail('Unsupported controller document version.');
  const attachments=attached?copyNativeControllerAttachments(document.attachments):undefined;
  const runtime=record(document.runtimeSource,['version','catalog','bindings','events','controllers','roots','actions','deformations']);
  if(runtime.version!=='native-animation-clocks/7'||clocks.bindings.length<1||clocks.bindings.length>32
    ||canonicalText(runtime.catalog)!==canonicalText(clocks.catalog)||canonicalText(runtime.bindings)!==canonicalText(clocks.bindings))fail('Runtime clock catalog or actor set differs.');
  const root=record(runtime.roots,['definition','bindings']),deformations=record(runtime.deformations,['constraints','morph','bindings']);
  const constraints=record(deformations.constraints,['version','poseSourceHash','sourceBones','receiverBones','mapping','ik']);
  if(constraints.version!=='native-controller-constraints/1'||!Array.isArray(constraints.receiverBones)||constraints.receiverBones.length!==16)fail('Receiver profile shape differs.');
  const poseHash=sha(canonicalText(root.definition));
  if(constraints.poseSourceHash!==poseHash)fail('Pose and receiver source pins differ.');
  // Full profile algorithms and enabled state sets remain validated by the real runtime admission.
  if(!deformations.morph||typeof deformations.morph!=='object'||Array.isArray(deformations.morph))fail('Missing morph profile.');
  const morph=deformations.morph as Record<string,unknown>;
  if(morph.version!=='native-controller-morph/1'||!Array.isArray(morph.cornerIds)||morph.cornerIds.length!==1536)fail('Morph corner source shape differs.');
  if([root.definition,deformations.constraints,morph].some(v=>Buffer.byteLength(JSON.stringify(v))>256*1024))fail('Cold controller profile byte budget.');
  const base=record(document.base,['path','hash']),basePath=path(base.path);
  if(!hash(base.hash)||morph.baseSourceHash!==base.hash)fail('Global authored morph base source pin differs.');
  const baseText=read(basePath,256*1024);if(sha(baseText)!==base.hash)fail('Morph base document bytes differ.');
  const baseDocument=record(parsed(baseText,256*1024),['version','parts']);
  if(!Array.isArray(baseDocument.parts))fail('Expected explicit morph base parts.');
  const version=baseDocument.version==='native-controller-morph-base/1'?'native-controller-resources/1':baseDocument.version==='native-controller-morph-base/2'?'native-controller-resources/2':undefined;
  let cornerCount:384|1536;try{cornerCount=nativeControllerPartition(version,baseDocument.parts.length).corners;}catch{fail('Invalid morph base partition version or count.');}
  const assets=new Map<string,RuntimeAssetReference>(resources.map(r=>[r.id,r])),sourceCache=new Map<string,{hash:string;source:ReturnType<typeof parseAnimationSource>}>(),meshCache=new Map<string,Uint8Array>();
  const parts:NativeControllerResourceCatalog['parts']=[],seen=new Set<string>(),flattened:string[]=[];
  let totalBytes=0;
  for(const [index,raw] of baseDocument.parts.entries()){
    const p=record(raw,['resource','sourceHash','skinId','cornerIds']);
    if(!id(p.resource)||!id(p.skinId)||!hash(p.sourceHash)||!Array.isArray(p.cornerIds)||p.cornerIds.length!==cornerCount||seen.has(p.resource))fail('Invalid or duplicate morph base part.');seen.add(p.resource);
    const asset=assets.get(p.resource);
    if(!asset||asset.kind!=='mesh'||!asset.projectPath.endsWith('.glb')||p.sourceHash!==(asset.derivedHash??asset.sourceHash))fail('Morph mesh not in the admitted artifact catalog.');
    const matching=skins.filter(([,c])=>c.component_type==='render:animation'&&c.enabled!==false&&c.value.skinId===p.skinId);
    if(matching.length!==clocks.bindings.length)fail('Each actor requires the declared skin part.');
    const first=matching[0]![1].value,animationPath=path(first.sourcePath);
    if(!hash(first.sourceHash)||matching.some(([,c])=>c.value.sourcePath!==animationPath||c.value.sourceHash!==first.sourceHash))fail('Skin animation resource pins differ.');
    let loaded=sourceCache.get(animationPath);
    if(!loaded){if(sourceCache.size>=16)fail('Controller animation resource count.');const text=read(animationPath,ANIMATION_RESOURCE_SAFETY.sourceBytes);totalBytes+=Buffer.byteLength(text);
      if(Buffer.byteLength(text)>ANIMATION_RESOURCE_SAFETY.sourceBytes)fail('Controller animation resource byte budget.');
      loaded={hash:sha(text),source:parseAnimationSource(text)};sourceCache.set(animationPath,loaded);}
    if(loaded.hash!==first.sourceHash)fail('Controller animation bytes differ.');
    const skin=loaded.source.skins.find(s=>s.id===p.skinId),skeleton=loaded.source.skeletons.find(s=>s.id===skin?.skeletonId);
    if(!skin||skin.meshResourceId!==p.resource||!skeleton||canonicalText(skeleton.bones)!==canonicalText(constraints.receiverBones))fail('Mesh skin or receiver bind skeleton differs.');
    const clockByKey=new Map(clocks.bindings.map(b=>[canonicalText(b.key),b]));
    const actorSet=new Set<string>();
    for(const [,c] of matching){const b=clockByKey.get(canonicalText({object:c.value.clockObject,component:c.value.clockComponent}));
      if(!b||actorSet.has(b.id))fail('Unknown or duplicate skin actor clock.');actorSet.add(b.id);
      const catalog=clocks.catalog.find(v=>v.id===b.animation);
      if(!catalog||loaded.source.animationId!==catalog.id||loaded.source.ticksPerSecond!==catalog.ticks_per_second
        ||loaded.source.clips.length!==catalog.clips.length||catalog.clips.some(c=>!loaded!.source.clips.some(s=>s.id===c.id&&s.durationTicks===c.duration_ticks)))fail('Controller animation clip catalog differs.');}
    let bytes=meshCache.get(asset.projectPath);if(!bytes){bytes=readBytes(asset.projectPath,64*1024*1024);if(bytes.byteLength>64*1024*1024)fail('Morph mesh file budget.');totalBytes+=bytes.byteLength;meshCache.set(asset.projectPath,bytes);}
    if(totalBytes>256*1024*1024||sha(bytes)!==p.sourceHash)fail('Mesh bytes or cold catalog byte budget differ.');
    const parse = () => nativeControllerGlbCorners(bytes!,skin.meshPartId,cornerCount);
    const corners = options.preparationCost ? options.preparationCost.measure({
      phase: 'controller-glb-corner-admission', inputPath: asset.projectPath, inputBytes: bytes.byteLength,
      references: resources.filter(r => r.projectPath === asset.projectPath && (r.derivedHash ?? r.sourceHash) === p.sourceHash),
    }, parse, value => ({ outputBytes: null, elementCount: value.length })) : parse();
    const vertices=new Set(skin.vertices.map(v=>v.vertexId));
    if(canonicalText(corners)!==canonicalText(p.cornerIds)||corners.some(id=>!vertices.has(id)))fail('Actual semantic corners differ from authored base or skin.');
    flattened.push(...corners);parts.push({resource:p.resource,sourceHash:p.sourceHash,skinId:p.skinId,animationPath,animationHash:loaded.hash,firstCorner:index*cornerCount,cornerCount});
  }
  if(canonicalText(flattened)!==canonicalText(morph.cornerIds))fail('Flattened base corners differ from morph profile.');
  const catalog:NativeControllerResourceCatalog={version:version!,controllerPath,controllerHash:options.controllerHash,basePath,baseHash:base.hash,
    poseSourceHash:poseHash,constraintHash:sha(canonicalText(deformations.constraints)),morphHash:sha(canonicalText(deformations.morph)),parts};
  return{runtimeSource:structuredClone(runtime),catalog,attachments,work:{baseReads:1,animationReads:sourceCache.size,meshReads:meshCache.size,coldBytes:totalBytes},
    scope:'RESOURCE_CLOSURE_VERIFIED_RUNTIME_AND_HOST_ADMISSION_REQUIRED' as const};
}
