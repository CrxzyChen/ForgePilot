import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createSelectedRenderAnimationFixture} from './selected-render-animation-fixture.ts';
import {nativeControllerGlbCorners} from '../../studio/resource-validation/native-controller-glb-corners.ts';

export const controllerSha=(value:string|Uint8Array)=>createHash('sha256').update(value).digest('hex');
export function controllerCanonical(value:any):any {
  return Array.isArray(value)?value.map(controllerCanonical):value&&typeof value==='object'
    ?Object.fromEntries(Object.keys(value).sort().map(k=>[k,controllerCanonical(value[k])])):value;
}
/** Fresh authored resource closure. Does not install state schemas, body links or either host. */
export function createControllerProjectResourceFixture(parent:string,materials:1|4=4){
  const f=createSelectedRenderAnimationFixture(parent,materials),source=JSON.parse(readFileSync(join(f.root,'animations/source.animation.json'),'utf8'));
  const clocks=f.definition.command.animation!,bones=source.skeletons[0].bones;
  const parts=source.skins.map((skin:any)=>{
    const resource=f.definition.resources.find(r=>r.id===skin.meshResourceId)!;
    return{resource:resource.id,sourceHash:resource.derivedHash??resource.sourceHash,skinId:skin.id,
      cornerIds:nativeControllerGlbCorners(readFileSync(join(f.root,resource.projectPath)),skin.meshPartId,materials===1?1536:384)};
  });
  const base={version:materials===1?'native-controller-morph-base/2':'native-controller-morph-base/1',parts},baseText=JSON.stringify(base,null,2)+'\n',baseHash=controllerSha(baseText);
  f.put('animations/controller-base.json',baseText);
  const pose={version:'native-controller-pose/1',nodes:source.nodes.map((n:any)=>({id:n.id,parentId:n.parentId,pose:n.pose})),
    bones,clips:source.clips.map((c:any)=>({id:c.id,durationTicks:c.durationTicks,tracks:c.tracks})),rootBoneId:'bone:joint0',
    mask:bones.map((b:any,i:number)=>({boneId:b.id,weight:i>=8?1:0})),layerWeight:.5,
    socket:{id:'socket:hand',boneId:'bone:joint2',offset:[1,0,0,0,0,1,0,0,0,0,1,0,0,.25,0,1]}};
  const bind=(component:string)=>clocks.bindings.map(b=>({instance:b.id,key:{object:b.key.object,component}}));
  const controller={version:'native-locomotion-controller/1',id:'controller:locomotion',entryState:'state:idle',
    parameters:[{id:'parameter:speed',default:0,min:0,max:1}],states:[{id:'state:idle',clipId:'clip:idle'},{id:'state:walk',clipId:'clip:walk'}],
    transitions:[{id:'transition:walk',from:'state:idle',to:'state:walk',parameter:'parameter:speed',operator:'gt',value:.5,durationTicks:15},
      {id:'transition:idle',from:'state:walk',to:'state:idle',parameter:'parameter:speed',operator:'lte',value:.5,durationTicks:15}]};
  const cornerIds=parts.flatMap((p:any)=>p.cornerIds),unique=[...new Set<string>(cornerIds)];
  const runtimeSource={version:'native-animation-clocks/7',catalog:clocks.catalog,bindings:clocks.bindings,
    events:{definition:{version:'native-animation-events/1',clips:source.clips.map((c:any)=>({id:c.id,durationTicks:c.durationTicks,
      markers:c.id==='clip:attack'?[{id:'animation-event:windup',tick:15},{id:'animation-event:hit',tick:45}]:[]}))},bindings:bind('instance:events')},
    controllers:{definition:controller,aliases:{'parameter:speed':'speed'},bindings:bind('instance:controller').map(b=>({...b,parameters:{object:b.key.object,component:'instance:parameters'}}))},
    roots:{definition:pose,bindings:bind('instance:root').map((b,i)=>({...b,body:'body:r15-'+i}))},
    actions:{definition:{version:'native-controller-actions/1',clipId:'clip:attack',layerId:'layer:upper-body',weight:.5},bindings:bind('instance:action')},
    deformations:{constraints:{version:'native-controller-constraints/1',poseSourceHash:controllerSha(JSON.stringify(controllerCanonical(pose))),
      sourceBones:bones,receiverBones:bones,mapping:bones.map((b:any)=>({sourceBoneId:b.id,targetBoneId:b.id,translationScale:1})),
      ik:{rootBoneId:'bone:joint0',jointBoneId:'bone:joint1',tipBoneId:'bone:joint2',target:[.5,.5,0],pole:[0,0,1],minBend:0,maxBend:Math.PI,weight:1}},
      morph:{version:'native-controller-morph/1',baseSourceHash:baseHash,cornerIds,
        targets:[{id:'morph:lift',name:'Lift',defaultWeight:0,deltas:unique.slice(0,384).map(vertexId=>({vertexId,position:[0,.1,0],normal:[0,.01,0],tangent:null}))},
          {id:'morph:spread',name:'Spread',defaultWeight:0,deltas:unique.slice(384,768).map(vertexId=>({vertexId,position:[.1,0,0],normal:[.01,0,0],tangent:null}))}],partTransform:null},
      bindings:bind('instance:deformation')}};
  const document={version:'native-animation-controller/1',runtimeSource,base:{path:'animations/controller-base.json',hash:baseHash}};
  const documentText=JSON.stringify(document,null,2)+'\n',controllerHash=controllerSha(documentText);
  f.put('animations/controllers.json',documentText);
  return{...f,source,clocks,base,document,documentText,controllerHash,
    scope:'FRESH_RESOURCE_CLOSURE_FIXTURE_RUNTIME_STATE_AND_HOSTS_NOT_INSTALLED'};
}
