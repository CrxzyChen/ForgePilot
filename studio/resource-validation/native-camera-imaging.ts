import { ProjectError } from '../contracts/project.ts';
import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import type { CameraImaging } from '../contracts/native-camera-imaging.ts';
export function selectedCameraImaging(
  object: Pick<SceneObjectDocument, 'components'>,
): CameraImaging | undefined {
  const rows = object.components.filter(
    (c) => c.type === 'render:camera-imaging',
  );
  const cameras = object.components.filter((c) => c.type === 'render:camera3d');
  const fail = () => {
    throw new ProjectError(
      'NATIVE_CAMERA_IMAGING_INVALID',
      'Imaging /1 requires one 3D camera, one companion, bounded exposure and a supported tone mapper.',
    );
  };
  if (rows.length > 1 || (rows.length && cameras.length !== 1)) fail();
  for (const row of rows) {
    const v = row.data;
    if (
      Object.keys(v).length !== 2 ||
      typeof v.exposureEV !== 'number' ||
      !Number.isFinite(v.exposureEV) ||
      v.exposureEV < -8 ||
      v.exposureEV > 8 ||
      !['linear', 'reinhard'].includes(v.toneMapping as string)
    )
      fail();
    if (row.enabled) {
      if (!cameras[0].enabled) fail();
      return {
        version: 'native-camera-imaging/1',
        exposureEV: v.exposureEV as number,
        toneMapping: v.toneMapping as 'linear' | 'reinhard',
      };
    }
  }
}
