import { ProjectError } from '../contracts/project.ts';
import type { SceneDocument, SceneObjectDocument } from '../contracts/scene-documents.ts';
import type { NativeRenderSelection } from '../contracts/native-render-project.ts';
import type { NativeCameraExposure, NativeExposureZone } from '../contracts/native-camera-exposure.ts';
import type { AnimationMatrix } from '../contracts/animation-bindings.ts';
import { invertAnimationMatrix } from '../engine-math/animation-math.ts';
const MIN_NORMAL_F32 = 2 ** -126;
const finite = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && Number.isFinite(Math.fround(v)) && v >= min && v <= max;
function fail(message: string): never { throw new ProjectError('NATIVE_CAMERA_EXPOSURE_INVALID', message); }
function exact(v: Record<string, unknown>, fields: readonly string[]) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== fields.length || fields.some(k => !Object.hasOwn(v, k))) fail('Missing or unknown exposure field.');
}
function ev(v: Record<string, unknown>) {
  if (!['minEV', 'maxEV', 'compensationEV'].every(k => finite(v[k], -8, 8)) || (v.minEV as number) > (v.maxEV as number)) fail('Invalid exposure range or compensation.');
}
export function selectedCameraExposure(object: Pick<SceneObjectDocument, 'components'>): NativeCameraExposure | undefined {
  const rows = object.components.filter(c => c.type === 'render:camera-exposure'), cameras = object.components.filter(c => c.type === 'render:camera3d');
  if (rows.length > 1 || (rows.length && (cameras.length !== 1 || object.components.some(c => c.type === 'render:camera-imaging')))) fail('One 3D camera exposure companion; manual imaging cannot coexist.');
  for (const row of rows) {
    const v = row.data;
    exact(v, ['version', 'toneMapping', 'minEV', 'maxEV', 'compensationEV', 'keyValue', 'brightenHalfLifeSeconds', 'darkenHalfLifeSeconds', 'lowPercentile', 'highPercentile']);
    ev(v);
    if (v.version !== 'native-camera-exposure/1' || !['linear', 'reinhard'].includes(v.toneMapping as string) || !finite(v.keyValue, .001, 1) || !finite(v.brightenHalfLifeSeconds, .01, 10) || !finite(v.darkenHalfLifeSeconds, .01, 10) || !finite(v.lowPercentile, 0, 1) || !finite(v.highPercentile, 0, 1) || v.lowPercentile >= v.highPercentile) fail('Invalid auto exposure settings.');
    if (row.enabled) {
      if (!cameras[0]!.enabled) fail('Enabled exposure requires enabled 3D camera.');
      const { toneMapping, ...autoExposure } = v;
      return { version: 'native-camera-imaging/2', toneMapping: toneMapping as 'linear' | 'reinhard', autoExposure: autoExposure as NativeCameraExposure['autoExposure'], zones: [] };
    }
  }
}
export function exposureZoneSettings(object: Pick<SceneObjectDocument, 'components'>) {
  const rows = object.components.filter(c => c.type === 'render:exposure-zone');
  if (rows.length > 1) fail('Duplicate exposure zone.');
  const row = rows[0];
  if (!row) return undefined;
  const v = row.data;
  exact(v, ['version', 'halfExtents', 'blendDistance', 'priority', 'minEV', 'maxEV', 'compensationEV']);
  ev(v);
  if (v.version !== 'native-exposure-zone/1' || !v.halfExtents || typeof v.halfExtents !== 'object' || Array.isArray(v.halfExtents)) fail('Invalid exposure zone version/extents.');
  const h = v.halfExtents as Record<string, unknown>;
  exact(h, ['x', 'y', 'z']);
  const halfExtents = ['x', 'y', 'z'].map(k => h[k]);
  if (!halfExtents.every(n => finite(n, MIN_NORMAL_F32, 100000)) || !finite(v.blendDistance, MIN_NORMAL_F32, Math.min(...halfExtents as number[])) || !finite(v.priority, -128, 127) || !Number.isInteger(v.priority)) fail('Invalid exposure zone bounds, blend or priority.');
  return { row, halfExtents: halfExtents as [number, number, number], blendDistance: v.blendDistance, priority: v.priority, minEV: v.minEV as number, maxEV: v.maxEV as number, compensationEV: v.compensationEV as number };
}
export function selectedExposureZone(object: SceneObjectDocument, world: AnimationMatrix | undefined, id: string): NativeExposureZone | undefined {
  const s = exposureZoneSettings(object);
  if (!s) return undefined;
  if (!world || world.some(n => !Number.isFinite(n) || !Number.isFinite(Math.fround(n)))) fail('Exposure zone requires finite authoritative affine transform.');
  let inverse: AnimationMatrix;
  try { inverse = invertAnimationMatrix(world); } catch { fail('Exposure zone transform must be invertible.'); }
  if (inverse.some(n => !Number.isFinite(Math.fround(n)))) fail('Exposure zone inverse exceeds GPU range.');
  if (s.row.enabled && object.enabled !== false && object.visible !== false) {
    const { row: _, ...settings } = s;
    return { id, worldToLocal: inverse, ...settings };
  }
}
export function validateCameraExposureSelection(scene: Pick<SceneDocument, 'space' | 'objects'>, rendering?: NativeRenderSelection): void {
  const rows = scene.objects.flatMap(o => o.components.filter(c => c.type === 'render:camera-exposure' || c.type === 'render:exposure-zone'));
  if (rows.length && rendering?.cameraExposure !== 'native-camera-exposure/1') throw new ProjectError('NATIVE_CAMERA_EXPOSURE_SELECTION_REQUIRED', 'Exposure declarations require explicit project10 cameraExposure selection.');
  if (rows.length && scene.space === '2d') fail('Exposure requires 3D or mixed scene.');
  const zones = rows.filter(c => c.type === 'render:exposure-zone');
  if (zones.length > 64 || (zones.length && !rows.some(c => c.type === 'render:camera-exposure'))) fail('At most64 zones and an auto exposure camera declaration required.');
  for (const object of scene.objects) { selectedCameraExposure(object); exposureZoneSettings(object); }
}
