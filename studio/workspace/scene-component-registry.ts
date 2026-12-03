import { projectComponents } from '../capabilities/capability-registry.ts';
import { SCENE_RESOURCE_CONTEXT_LIMITS } from '../contracts/scene-resource-context.ts';
import { SceneRuntimeSources } from './scene-runtime-sources.ts';

/** Use the same run-manifest ownership as an ordinary save. An unbound
 * Studio scene gets the conventional authoring declarations. */
export function sceneProjectComponents(root: string, scene: string) {
  return sceneComponentRegistry(root, scene).components;
}

export function sceneComponentRegistry(root: string, scene: string) {
  const sources = new SceneRuntimeSources(root, undefined, SCENE_RESOURCE_CONTEXT_LIMITS.metadataBytes);
  const manifest = sources.owner(scene)?.[1].value;
  const path = typeof manifest?.registry === 'string' ? manifest.registry : 'capabilities/components.json';
  return {
    path,
    components: projectComponents(root, path, typeof manifest?.version === 'string' ? manifest.version : undefined),
    builtins: Array.isArray(manifest?.builtin_components) ? manifest.builtin_components : [],
  };
}
