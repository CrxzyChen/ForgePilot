import type { SceneObjectDocument } from '../contracts/scene-documents.ts';

export function sceneTransformSpace(componentType: string): '2d' | '3d' | 'ui' | undefined {
  switch (componentType) {
    case 'core:transform2d': return '2d';
    case 'core:transform3d': return '3d';
    case 'core:ui-transform': return 'ui';
  }
}

/** With no explicit target, existing authoring commands edit the first transform in source order. */
export function findSceneTransform(object: SceneObjectDocument | undefined, componentId?: string) {
  return object?.components.find(component =>
    (componentId === undefined || component.id === componentId) &&
    sceneTransformSpace(component.type) !== undefined,
  );
}
