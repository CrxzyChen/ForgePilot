import type {RuntimePublication} from './native-runtime-publication.ts';
import type {NativeControllerWire} from '../contracts/native-controller-wire.ts';
import {packNativeControllerRender,unpackNativeControllerRender} from '../presentation/native-controller-wire.ts';
import {ownTransferredPresentationNativeControllerRender} from '../resource-validation/native-controller-render.ts';

/** Private Electron delivery only; registry/snapshot/SDK DTOs stay unchanged. */
export type RuntimeControllerPublication = {
 version:'runtime-controller-publication/1';
 publicationVersion:RuntimePublication['version'];
 runtime:RuntimePublication['runtime'];
 audio?:RuntimePublication['audio'];
 render:RuntimePublication['render'];
 controller:NativeControllerWire;
};
export type RuntimePublicationDelivery = RuntimePublication | RuntimeControllerPublication;

export function packRuntimeControllerPublication(publication:RuntimePublication):RuntimePublicationDelivery {
 const render=publication.render;
 const controller=render.kind==='delta'?render.patch.controller:render.kind==='replace'?render.snapshot?.payload.controller:undefined;
 if(!controller)return publication;
 const wire=packNativeControllerRender(controller);
 let detached:RuntimePublication['render'];
 if(render.kind==='delta'){
  const {controller:_controller,...patch}=render.patch;
  detached=Object.freeze({...render,patch:Object.freeze(patch)});
 }else if(render.kind==='replace'&&render.snapshot){
  const {controller:_controller,...payload}=render.snapshot.payload;
  detached=Object.freeze({...render,snapshot:Object.freeze({...render.snapshot,payload:Object.freeze(payload)})});
 }else throw Error('RUNTIME_CONTROLLER_TRANSPORT_RENDER');
 return Object.freeze({version:'runtime-controller-publication/1',publicationVersion:publication.version,runtime:publication.runtime,
  ...(publication.audio?{audio:publication.audio}:{}),render:detached,controller:wire});
}

export function unpackRuntimeControllerPublication(delivery:RuntimePublicationDelivery,ownership?:'message-port-transfer/1'):RuntimePublication {
 if(ownership!==undefined&&ownership!=='message-port-transfer/1')throw Error('RUNTIME_RENDER_TRANSPORT_OWNERSHIP');
 if(delivery.version!=='runtime-controller-publication/1')return delivery;
 const keys=['version','publicationVersion','runtime','render','controller',...(Object.hasOwn(delivery,'audio')?['audio']:[])];
 if(Object.keys(delivery).length!==keys.length||keys.some(k=>!Object.hasOwn(delivery,k)))throw Error('RUNTIME_CONTROLLER_TRANSPORT_FIELDS');
 const render=delivery.render;
 if((render.kind!=='replace'&&render.kind!=='delta')||!render.snapshot)throw Error('RUNTIME_CONTROLLER_TRANSPORT_RENDER');
 if(render.kind==='delta'?Object.hasOwn(render.patch,'controller'):Object.hasOwn(render.snapshot.payload,'controller'))throw Error('RUNTIME_CONTROLLER_TRANSPORT_DUPLICATE');
 const controller=ownership==='message-port-transfer/1'
  ?ownTransferredPresentationNativeControllerRender(delivery.controller)
  :unpackNativeControllerRender(delivery.controller),snapshot=render.snapshot;
 if(controller.observation.session!==snapshot.sessionId||controller.observation.session!==delivery.runtime.sessionId
  ||controller.observation.revision!==delivery.runtime.executionRevision||controller.observation.tick!==snapshot.tick
  ||controller.observation.tick!==delivery.runtime.tick)throw Error('RUNTIME_CONTROLLER_TRANSPORT_IDENTITY');
 const expanded:RuntimePublication['render']=render.kind==='delta'
  ?{...render,patch:{...render.patch,controller}}
  :{...render,snapshot:{...render.snapshot!,payload:{...render.snapshot!.payload,controller}}};
 return {version:delivery.publicationVersion,runtime:delivery.runtime,...(delivery.audio?{audio:delivery.audio}:{}),render:expanded};
}
