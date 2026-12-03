import type {NativeRenderPatch,NativeRenderPatchDelivery} from '../contracts/session-data.ts';
import {packNativeControllerRender} from './native-controller-wire.ts';
import {ownEncodedNativeControllerRender,ownTransferredEncodedNativeControllerRender,ownTransferredPresentationNativeControllerRender} from '../resource-validation/native-controller-render.ts';

/** Fresh numeric transport allocation only; no source/world buffers are moved. */
export function packNativeControllerRenderPatch(patch:NativeRenderPatch|null|undefined):NativeRenderPatchDelivery|null|undefined {
 if(!patch?.controller)return patch;
 const {controller,...rest}=patch;
 return Object.freeze({version:'native-controller-render-patch/1',patch:Object.freeze(rest),controller:packNativeControllerRender(controller)});
}
export function unpackNativeControllerRenderPatch(delivery:NativeRenderPatchDelivery):NativeRenderPatch {
 return unpack(delivery,ownEncodedNativeControllerRender);
}
/** Sole consumer of a freshly transferred native Worker message. */
export function consumeTransferredNativeControllerRenderPatch(delivery:NativeRenderPatchDelivery):NativeRenderPatch {
 return unpack(delivery,ownTransferredEncodedNativeControllerRender);
}
/** Installed render Worker: full admission, with lazy immutable presentation fields. */
export function consumeTransferredPresentationRenderPatch(delivery:NativeRenderPatchDelivery):NativeRenderPatch {
  return unpack(delivery,ownTransferredPresentationNativeControllerRender);
}
function unpack(delivery:NativeRenderPatchDelivery,own:typeof ownEncodedNativeControllerRender):NativeRenderPatch {
 if(!Object.hasOwn(delivery,'version'))return delivery as NativeRenderPatch;
 if(!('version'in delivery)||delivery.version!=='native-controller-render-patch/1'
  ||Object.keys(delivery).length!==3||!Object.hasOwn(delivery,'patch')||!Object.hasOwn(delivery,'controller')
  ||Object.hasOwn(delivery.patch,'controller'))throw Error('NATIVE_CONTROLLER_RENDER_TRANSPORT_INVALID');
 return {...delivery.patch,controller:own(delivery.controller)};
}
