import type { RuntimeAssetReference } from './runtime-session-protocol.ts';
import type { NativeRenderSelection } from './native-render-project.ts';

/** Authored metadata only. This is neither compiled resource admission nor a runtime frame. */
export type SceneResourceContext = {
  format: 'scene-resource-context/1';
  source: {path:string;sceneId:string;rawSha256:string;jsonSha256:string};
  state: 'BOUND' | 'UNBOUND';
  manifest: string | null;
  version: string;
  /** Legacy selections retain their string form; optional capabilities retain the complete typed selection. */
  rendering: 'native-scene-render/1' | NativeRenderSelection | null;
  resources: RuntimeAssetReference[];
  dependencies: {path:string;sha256:string;bytes:number}[];
};
export function sceneResourceRenderSelection(context: Pick<SceneResourceContext, 'rendering'>): NativeRenderSelection | undefined {
  return typeof context.rendering === 'string' ? {version:context.rendering} : context.rendering ?? undefined;
}
export const SCENE_RESOURCE_CONTEXT_LIMITS = Object.freeze({sceneBytes:4194304,metadataFileBytes:1048576,metadataBytes:67108864,returnedBytes:2097152,manifests:257});
