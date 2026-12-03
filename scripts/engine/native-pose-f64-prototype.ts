import type {NativeControllerResourceCatalog} from '../../studio/contracts/native-controller-resources.ts';
import {unpackNativeControllerRender} from '../../studio/presentation/native-controller-wire.ts';

/** Diagnostic-only reconstruction plus existing complete controller validator.
 * This is a stronger admission scope than plain pose request validation. */
export function decodeNativePoseF64Prototype(value:unknown,catalog:NativeControllerResourceCatalog) {
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('NATIVE_POSE_F64_PROTOTYPE_INVALID');
 const wire=value as Record<string,unknown>;
 if(Object.keys(wire).length!==3||wire.version!=='native-animation-pose-f64/1'||!Object.hasOwn(wire,'observation')
  ||typeof wire.valuesBase64!=='string'||wire.valuesBase64.length>1284096||wire.valuesBase64.length%4!==0
  ||!/^[A-Za-z0-9+/]*={0,2}$/u.test(wire.valuesBase64))throw Error('NATIVE_POSE_F64_PROTOTYPE_INVALID');
 const bytes=Buffer.from(wire.valuesBase64,'base64');if(bytes.length>963072||bytes.toString('base64')!==wire.valuesBase64)throw Error('NATIVE_POSE_F64_PROTOTYPE_INVALID');
 // A fresh transport allocation, never a source/solver buffer or public handle.
 const values=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
 return unpackNativeControllerRender({version:'native-controller-f64/1',catalog,observation:wire.observation,values}).observation;
}
