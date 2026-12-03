import type { RuntimeRenderSnapshot } from '../../contracts/runtime-session-protocol.ts';
import { isOwnedNativeControllerRender } from '../../resource-validation/native-controller-render.ts';
import { isPrivateRuntimeRenderData } from '../../workspace/native-runtime-publication.ts';
import type { ViewportFrameSource } from './viewport-frame-source.ts';
import { createViewportResourceTargets } from './viewport-resource-targets.ts';

export function selectViewportImages(drawables: RuntimeRenderSnapshot['payload']['drawables'], visible: boolean, projectRoot?: string) {
  if (projectRoot && visible && isPrivateRuntimeRenderData(drawables) &&
      Object.getPrototypeOf(drawables) === Array.prototype &&
      !Object.hasOwn(drawables, 'filter') && !Object.hasOwn(drawables, 'constructor')) {
    const images = new Map<string, NonNullable<RuntimeRenderSnapshot['payload']['drawables'][number]['asset']>>();
    for (let index = 0; index < drawables.length; index++) {
      if (!(index in drawables)) continue;
      const drawable = drawables[index];
      if (!drawable.visible) continue;
      if (drawable.primitive === 'sprite2d') {
        if (drawable.asset !== undefined) images.set(drawable.asset.id, drawable.asset);
      } else if (drawable.primitive === 'mesh3d') {
        const material = drawable.materialBinding;
        if (drawable.texture !== undefined) images.set(drawable.texture.id, drawable.texture);
        if (material?.normalTexture !== undefined) images.set(material.normalTexture.id, material.normalTexture);
        if (material?.metallicRoughnessTexture !== undefined) images.set(material.metallicRoughnessTexture.id, material.metallicRoughnessTexture);
      }
    }
    return [...images.values()];
  }
  return !projectRoot || !visible ? [] : [...new Map(drawables
    .filter(d => d.visible)
    .flatMap(d => (d.primitive === 'sprite2d' ? [d.asset] : d.primitive === 'mesh3d'
      ? [d.texture, d.materialBinding?.normalTexture, d.materialBinding?.metallicRoughnessTexture] : [])
      .filter(r => r !== undefined).map(r => [r.id, r] as const))).values()];
}

function classifications(snapshot: RuntimeRenderSnapshot) {
  return {
    has3d: snapshot.payload.drawables.some(d => d.visible && d.space === '3d'),
    selectedWorld2d: snapshot.payload.drawables.some(d => d.space === '2d' &&
      (d.atlasRegionUnits === 'pixels' || d.primitive === 'shape2d')),
    hasImageReferences: snapshot.payload.drawables.some(d => d.visible && !!d.asset),
  };
}
type Selection = ReturnType<typeof classifications> & ReturnType<ReturnType<typeof createViewportResourceTargets>> & {
  images: ReturnType<typeof selectViewportImages>;
  imageKey: string;
};
type Content = { snapshot: RuntimeRenderSnapshot; selection?: Selection };

function samePayloadDependencies(a: RuntimeRenderSnapshot['payload'], b: RuntimeRenderSnapshot['payload']) {
  const keys = Object.keys(a).filter(key => key !== 'drawables' && key !== 'controller');
  const nextKeys = Object.keys(b).filter(key => key !== 'drawables' && key !== 'controller');
  return keys.length === nextKeys.length && keys.every(key => Object.hasOwn(b, key) &&
    Object.is(Reflect.get(a, key), Reflect.get(b, key))) && a.controller?.catalog === b.controller?.catalog;
}

/** One current resource dependency version, separate from the authoritative frame.
 * Only admitted private 3D publications may reuse it. Strings are the existing
 * loaders' detached inputs; generic/editor and Canvas raster versions stay intact.
 */
export function createViewportContentSource(source: ViewportFrameSource, visible: boolean, projectRoot?: string) {
  const targets = createViewportResourceTargets();
  let observed: RuntimeRenderSnapshot | undefined;
  let current: Content | undefined;
  const getSnapshot = (): Content => {
    const next = source.getContentSnapshot();
    if (observed === next) return current!;
    if (!isPrivateRuntimeRenderData(next.payload) || !isOwnedNativeControllerRender(next.payload.controller)) {
      observed = next;
      return current = { snapshot: next };
    }
    const flags = classifications(next);
    if (!flags.has3d) { observed = next; return current = { snapshot: next }; }
    const images = selectViewportImages(next.payload.drawables, visible, projectRoot);
    const selection = { ...targets(next, visible, projectRoot), ...flags, images, imageKey: JSON.stringify(images) };
    // Failed selection must never cache the previous version for a new frame.
    const previous = current?.snapshot, old = current?.selection;
    if (previous && old && previous.protocolVersion === next.protocolVersion && previous.kind === next.kind &&
        previous.sessionId === next.sessionId && previous.generation === next.generation &&
        previous.correlationId === next.correlationId && samePayloadDependencies(previous.payload, next.payload) &&
        old.objTargets === selection.objTargets && old.modelTargets === selection.modelTargets &&
        old.animationTargets === selection.animationTargets && old.imageKey === selection.imageKey &&
        old.has3d === selection.has3d && old.selectedWorld2d === selection.selectedWorld2d &&
        old.hasImageReferences === selection.hasImageReferences) { observed = next; return current!; }
    observed = next;
    return current = { snapshot: next, selection };
  };
  return { getSnapshot, subscribe: source.subscribeFrames };
}
