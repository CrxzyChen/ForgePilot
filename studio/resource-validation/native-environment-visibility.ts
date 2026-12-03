import { ProjectError } from '../contracts/project.ts';
import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import type { EnvironmentVisibility } from '../contracts/native-environment-visibility.ts';
export function selectedEnvironmentVisibility(object: Pick<SceneObjectDocument, 'components'>): EnvironmentVisibility | undefined {
  const rows = object.components.filter(c => c.type === 'render:environment-visibility');
  const cameras = object.components.filter(c => c.type === 'render:camera3d');
  const fail = (): never => { throw new ProjectError('NATIVE_ENVIRONMENT_VISIBILITY_INVALID', 'World environment visibility /1 requires one 3D camera and bounded center, radius, resolution and strength.'); };
  if (rows.length > 1 || (rows.length && cameras.length !== 1)) fail();
  for (const row of rows) {
    const v = row.data;
    if (Object.keys(v).length !== 7 || v.version !== 'native-environment-visibility/1') fail();
    for (const [name, lo, hi] of [['centerX',-100000,100000],['centerY',-100000,100000],['centerZ',-100000,100000],['radius',4,128],['strength',0,1]] as const) {
      const n = v[name];
      if (typeof n !== 'number' || !Number.isFinite(n) || n < lo || n > hi) fail();
    }
    if (![256,512,1024].includes(v.resolution as number)) fail();
    if (row.enabled) {
      if (!cameras[0].enabled) fail();
      return {version:'native-environment-visibility/1',centerX:v.centerX as number,centerY:v.centerY as number,centerZ:v.centerZ as number,radius:v.radius as number,resolution:v.resolution as 256|512|1024,strength:v.strength as number};
    }
  }
}
