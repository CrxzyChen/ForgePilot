import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from './resource-path.ts';
import { ProjectError } from '../contracts/project.ts';
import type { prepareNativeProjectDefinition } from './native-project-loader.ts';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';

type Definition = ReturnType<typeof prepareNativeProjectDefinition>;
/** Compiled bindings are authoritative; authoring source strings are not dependency discovery. */
export function nativeAnimationDeliveryClosure(
  root: string,
  definitions: readonly Definition[],
): {
  schemaVersion: '1.0.0';
  target: 'forgepilot-native-player';
  scope: string;
  externalGlb: { animationIncluded: boolean; warning: string };
  files: Array<{ path: string; sha256: string; bytes: number }>;
  bindings: Array<{
    resourceId: string;
    sourcePath: string;
    schemaVersion: string;
  }>;
} {
  const files = new Map<
    string,
    { path: string; sha256: string; bytes: number }
  >();
  const bindings: Array<{
    resourceId: string;
    sourcePath: string;
    schemaVersion: string;
  }> = [];
  let total = 0;
  const pinControllerFile=(sourcePath:string,sourceHash:string,limit:number)=>{
    const prior=files.get(sourcePath);
    if(prior){if(prior.sha256!==sourceHash)throw new ProjectError('BUILD_ANIMATION_STALE',sourcePath);return;}
    assertModelTransactionPaths(root,[sourcePath]);
    const path=join(root,sourcePath),stat=lstatSync(path);
    if(!stat.isFile()||stat.size>limit)throw new ProjectError('BUILD_ANIMATION_BUDGET',sourcePath);
    const bytes=readFileSync(path),sha256=createHash('sha256').update(bytes).digest('hex');
    if(bytes.length!==stat.size||sha256!==sourceHash)throw new ProjectError('BUILD_ANIMATION_STALE',sourcePath);
    total+=bytes.length;if(files.size>=4096||total>512*1024*1024)throw new ProjectError('BUILD_ANIMATION_BUDGET','Controller delivery closure exceeds budget.');
    files.set(sourcePath,{path:sourcePath,sha256,bytes:bytes.length});
  };
  for (const definition of definitions) {
    const controller=definition.controllerResources;
    if(definition.command.animation?.version==='native-animation-clocks/7'&&!controller)
      throw new ProjectError('BUILD_ANIMATION_STALE','Full controller resource closure is missing.');
    if(controller){
      pinControllerFile(controller.controllerPath,controller.controllerHash,2*1024*1024);
      pinControllerFile(controller.basePath,controller.baseHash,256*1024);
      for(const part of controller.parts){
        pinControllerFile(part.animationPath,part.animationHash,ANIMATION_RESOURCE_SAFETY.sourceBytes);
        const asset=definition.resources.find(r=>r.id===part.resource);
        if(!asset||(asset.derivedHash??asset.sourceHash)!==part.sourceHash)throw new ProjectError('BUILD_ANIMATION_STALE',part.resource);
        pinControllerFile(asset.projectPath,part.sourceHash,64*1024*1024);
      }
    }
    const meshes = new Map(
      definition.scene.objects.map((object) => [
        object.id,
        object.components.find((c) => c.enabled && c.type === 'render:mesh3d')
          ?.data.mesh,
      ]),
    );
    for (const skin of definition.command.animation?.skins ?? []) {
      const { sourcePath, sourceHash } = skin.value;
      const prior = files.get(sourcePath!);
      if (prior && prior.sha256 !== sourceHash)
        throw new ProjectError('BUILD_ANIMATION_STALE', sourcePath!);
      if (!prior) {
        assertModelTransactionPaths(root, [sourcePath!]);
        const path = join(root, sourcePath!);
        const stat = lstatSync(path);
        if (!stat.isFile() || stat.size > ANIMATION_RESOURCE_SAFETY.sourceBytes)
          throw new ProjectError('BUILD_ANIMATION_BUDGET', sourcePath!);
        const bytes = readFileSync(path);
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        if (bytes.length !== stat.size || sha256 !== sourceHash)
          throw new ProjectError('BUILD_ANIMATION_STALE', sourcePath!);
        total += bytes.length;
        if (files.size >= 4096 || total > 512 * 1024 * 1024)
          throw new ProjectError(
            'BUILD_ANIMATION_BUDGET',
            'Native animation closure exceeds delivery budget.',
          );
        files.set(sourcePath!, {
          path: sourcePath!,
          sha256,
          bytes: bytes.length,
        });
      }
      const resourceId = meshes.get(skin.key.object);
      if (
        typeof resourceId !== 'string' ||
        !definition.resources.some((r) => r.id === resourceId)
      )
        throw new ProjectError('BUILD_ANIMATION_MESH', skin.key.object);
      bindings.push({
        resourceId,
        sourcePath: sourcePath!,
        schemaVersion: definition.rendering ? '1.9.0' : '1.8.0',
      });
    }
  }
  return {
    schemaVersion: '1.0.0',
    target: 'forgepilot-native-player',
    files: [...files.values()].sort((a, b) => a.path.localeCompare(b.path)),
    bindings,
    externalGlb: {
      animationIncluded: false,
      warning:
        'Mesh GLB contains geometry; native animation requires the compiled program and its versioned animation sources.',
    },
    scope:
      definitions.some(d=>d.controllerResources)
        ? 'Verified compiler controller/base/animation/mesh resource closure. Does not establish Player controller rendering or runtime admission.'
        : 'Sources referenced by admitted native static skin bindings across all compiled scenes; mesh artifacts are copied by the native resource catalog. Advanced animation dependencies require their own admitted contracts.',
  };
}
