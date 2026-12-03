import {readFileSync,lstatSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import type {NativeControllerResourceCatalog} from '../contracts/native-controller-resources.ts';
import {prepareNativeProjectDefinition} from './native-project-loader.ts';
import {nativeAnimationDeliveryClosure} from './native-animation-delivery.ts';
import {assertModelTransactionPaths} from './resource-path.ts';
import {ProjectError} from '../contracts/project.ts';
import {copyNativeControllerResourceCatalog} from '../resource-validation/native-controller-render.ts';
import {readNativeSceneCatalog} from './native-scene-catalog.ts';

function canonical(value:unknown):unknown {
  return Array.isArray(value)?value.map(canonical):value&&typeof value==='object'
    ?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,canonical(v)])):value;
}
/** Cold compiler/resource admission only. Does not grant guest or renderer sampling. */
export function prepareNativeControllerPreviewResources(root:string,expected:NativeControllerResourceCatalog,imageInspectorExecutable?:string,uiFontPath?:string) {
  expected=copyNativeControllerResourceCatalog(expected);
  const backend=imageInspectorExecutable===undefined?undefined:{imageInspectorExecutable,uiFontPath};
  let definition=prepareNativeProjectDefinition(root,undefined,backend);
  if(definition.controllerResources?.controllerHash!==expected.controllerHash && existsSync(join(root,'scripts/scenes.json'))) {
    // The fixed authored scene catalog selects portable manifests; a request cannot name a filesystem path.
    for(const manifest of new Set(readNativeSceneCatalog(root).values())) {
      assertModelTransactionPaths(root,[manifest]);const info=lstatSync(join(root,manifest));
      if(!info.isFile()||info.size>1024*1024)throw new ProjectError('NATIVE_CONTROLLER_RESOURCE_INVALID','Scene manifest byte budget exceeded.');
      const raw=JSON.parse(readFileSync(join(root,manifest),'utf8')) as {animation?:{controllerHash?:string}};
      if(raw.animation?.controllerHash===expected.controllerHash){definition=prepareNativeProjectDefinition(root,manifest,backend);break;}
    }
  }
  const catalog=definition.controllerResources;
  if(!catalog||definition.command.animation?.version!=='native-animation-clocks/7'
    ||JSON.stringify(canonical(expected))!==JSON.stringify(canonical(catalog)))
    throw new ProjectError('NATIVE_CONTROLLER_RESOURCE_INVALID','Controller preview catalog differs from the selected project.');
  const closure=nativeAnimationDeliveryClosure(root,[definition]);
  assertModelTransactionPaths(root,[catalog.controllerPath]);
  if(lstatSync(join(root,catalog.controllerPath)).size>2*1024*1024)
    throw new ProjectError('NATIVE_CONTROLLER_RESOURCE_INVALID','Controller preview byte budget exceeded.');
  const bytes=readFileSync(join(root,catalog.controllerPath));
  if(createHash('sha256').update(bytes).digest('hex')!==catalog.controllerHash)
    throw new ProjectError('NATIVE_CONTROLLER_RESOURCE_INVALID','Controller resource changed during preparation.');
  const document=JSON.parse(bytes.toString('utf8')) as {runtimeSource:{deformations:{morph:unknown}}};
  return{version:'native-controller-resource-preview/1' as const,catalog,
    actorIds:definition.command.animation.bindings.map(b=>b.id),morphProfile:document.runtimeSource.deformations.morph,
    guards:closure.files.map(f=>({path:f.path,sha256:f.sha256,bytes:f.bytes}))};
}
