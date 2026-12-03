import { ProjectError } from '../contracts/project.ts';
import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import type { SpatialLighting } from '../contracts/native-spatial-lighting.ts';
export function selectedSpatialLighting(object: Pick<SceneObjectDocument, 'components'>): SpatialLighting | undefined {
  const rows = object.components.filter(c => c.type === 'render:spatial-lighting');
  const cameras = object.components.filter(c => c.type === 'render:camera3d');
  const fail = (): never => { throw new ProjectError('NATIVE_SPATIAL_LIGHTING_INVALID', 'Spatial lighting /1 requires one 3D camera and bounded world-space radius/strengths.'); };
  if (rows.length > 1 || (rows.length && cameras.length !== 1)) fail();
  for (const row of rows) {
    const v = row.data;
    if (Object.keys(v).length !== 4 || v.version !== 'native-spatial-lighting/1') fail();
    for (const [name, lo, hi] of [['radius', 0.1, 8], ['occlusionStrength', 0, 1], ['indirectStrength', 0, 1]] as const) {
      const n = v[name];
      if (typeof n !== 'number' || !Number.isFinite(n) || n < lo || n > hi) fail();
    }
    if (row.enabled) {
      if (!cameras[0].enabled) fail();
      return {version: 'native-spatial-lighting/1', radius: v.radius as number, occlusionStrength: v.occlusionStrength as number, indirectStrength: v.indirectStrength as number};
    }
  }
}
