import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import { ProjectError } from '../contracts/project.ts';
import { NATIVE_CAMERA3D_DESCRIPTOR } from '../contracts/native-camera3d-descriptor.ts';

/** Selected source camera fields; no live world, device, VM or compiler. */
export function selectedNativeCamera(
  camera: SceneObjectDocument['components'][number],
) {
  const data = camera.data;
  const fail = (): never => {
    throw new ProjectError(
      'NATIVE_RENDER_CAMERA_INVALID',
      'Invalid selected camera fields or projection.',
    );
  };
  if (
    Object.keys(data).length !== 7 ||
    Object.keys(data).some(
      (k) => !NATIVE_CAMERA3D_DESCRIPTOR.fields.some((f) => f.name === k),
    )
  )
    fail();
  const fov = data.fieldOfView,
    near = data.near,
    far = data.far,
    height = data.orthographicHeight;
  if (
    [fov, near, far, height].some(
      (v) =>
        typeof v !== 'number' ||
        !Number.isFinite(v) ||
        !Number.isFinite(Math.fround(v as number)),
    )
  )
    fail();
  if (
    typeof fov !== 'number' ||
    typeof near !== 'number' ||
    typeof far !== 'number' ||
    typeof height !== 'number'
  )
    return fail();
  if (
    fov < 1 ||
    fov > 179 ||
    near <= 0 ||
    near > 100 ||
    far <= near ||
    far > 1000 ||
    Math.fround(far) <= Math.fround(near) ||
    height < 0.1 ||
    height > 100000 ||
    Math.abs(Math.fround(near)) < 2 ** -126 ||
    typeof data.primary !== 'boolean' ||
    !['perspective', 'orthographic'].includes(String(data.projection)) ||
    typeof data.clearColor !== 'string' ||
    !/^#[0-9a-fA-F]{6}(?:[fF]{2})?$/u.test(data.clearColor)
  )
    fail();
  return {
    projection: data.projection as 'perspective' | 'orthographic',
    height,
    near,
    far,
    fov,
  };
}
