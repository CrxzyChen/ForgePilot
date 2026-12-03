import { projectSceneToRenderSnapshot } from '../../presentation/runtime-projection.ts';
import { modelContentHash } from '../../model/model-content-hash.ts';

export function projectEditorScene(input: Parameters<typeof projectSceneToRenderSnapshot>[0]) {
  const frame = projectSceneToRenderSnapshot(input);
  if (!frame.payload.drawables.some(draw => draw.primitive === 'mesh3d')) return frame;

  // Component IDs are local to an object. Match the native renderer's
  // stable identity pair before handing authored geometry to viewport caches.
  const drawables = frame.payload.drawables.map(draw => draw.primitive === 'mesh3d'
    ? { ...draw, id: `render:${modelContentHash(JSON.stringify([draw.objectId, draw.id]))}` as const }
    : draw);
  return { ...frame, payload: { ...frame.payload, drawables } };
}
