import type { Quaternion, RuntimeCameraProjection, RuntimeDrawableProjection, RuntimeRenderSnapshot, RuntimeTransform3D } from '../../contracts/runtime-session-protocol.ts';
import { affineCamera3d } from '../../presentation/affine-camera3d.ts';
import { invertAnimationMatrix } from '../../engine-math/animation-math.ts';
type Mat4 = Float32Array;
export type ViewportNavigation = { yaw: number; pitch: number; distance: number; panX: number; panY: number };
export function multiply(left: Mat4, right: Mat4): Mat4 {
  const result = new Float32Array(16);
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      let value = 0;
      for (let index = 0; index < 4; index += 1) {
        value += left[index * 4 + row] * right[column * 4 + index];
      }
      result[column * 4 + row] = value;
    }
  }
  return result;
}

function quaternionMatrix([x, y, z, w]: Quaternion): Mat4 {
  const x2 = x + x;
  const y2 = y + y;
  const z2 = z + z;
  return new Float32Array([
    1 - y * y2 - z * z2,
    x * y2 + w * z2,
    x * z2 - w * y2,
    0,
    x * y2 - w * z2,
    1 - x * x2 - z * z2,
    y * z2 + w * x2,
    0,
    x * z2 + w * y2,
    y * z2 - w * x2,
    1 - x * x2 - y * y2,
    0,
    0,
    0,
    0,
    1,
  ]);
}

function multiplyQuaternion(left: Quaternion, right: Quaternion): Quaternion {
  const [ax, ay, az, aw] = left;
  const [bx, by, bz, bw] = right;
  const value: Quaternion = [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
  const length = Math.hypot(...value) || 1;
  return [
    value[0] / length,
    value[1] / length,
    value[2] / length,
    value[3] / length,
  ];
}

function modelMatrix(transform: RuntimeTransform3D): Mat4 {
  const result = quaternionMatrix(transform.rotation);
  for (let row = 0; row < 3; row += 1) {
    result[row] *= transform.scale[0];
    result[4 + row] *= transform.scale[1];
    result[8 + row] *= transform.scale[2];
  }
  result[12] = transform.position[0];
  result[13] = transform.position[1];
  result[14] = transform.position[2];
  return result;
}

/** Internal numeric preparation entry; never part of the Game SDK/protocol. */
export function drawableModelMatrix(drawable: RuntimeDrawableProjection): Mat4 {
  if (drawable.worldMatrix !== undefined) {
    if (
      !Array.isArray(drawable.worldMatrix) ||
      drawable.worldMatrix.length !== 16
    )
      throw new RangeError('Invalid derived world matrix.');
    invertAnimationMatrix(drawable.worldMatrix);
    const matrix = new Float32Array(drawable.worldMatrix);
    if (matrix.some((v) => !Number.isFinite(v)))
      throw new RangeError('Derived world matrix exceeds GPU range.');
    return matrix;
  }
  return modelMatrix(drawable.transform3d!);
}
function viewMatrix(transform: RuntimeTransform3D): Mat4 {
  const [x, y, z, w] = transform.rotation;
  const inverseRotation = quaternionMatrix([-x, -y, -z, w]);
  const [tx, ty, tz] = transform.position;
  inverseRotation[12] = -(
    inverseRotation[0] * tx +
    inverseRotation[4] * ty +
    inverseRotation[8] * tz
  );
  inverseRotation[13] = -(
    inverseRotation[1] * tx +
    inverseRotation[5] * ty +
    inverseRotation[9] * tz
  );
  inverseRotation[14] = -(
    inverseRotation[2] * tx +
    inverseRotation[6] * ty +
    inverseRotation[10] * tz
  );
  return inverseRotation;
}

function orthographic(
  height: number,
  aspect: number,
  near: number,
  far: number,
): Mat4 {
  if (
    ![height, aspect, near, far].every(
      (v) => Number.isFinite(v) && Number.isFinite(Math.fround(v)),
    ) ||
    height <= 0 ||
    aspect <= 0 ||
    near <= 0 ||
    far <= near ||
    Math.fround(far) <= Math.fround(near)
  )
    throw new RangeError('Invalid 3D orthographic camera projection.');
  const result = new Float32Array([
    2 / (height * aspect),
    0,
    0,
    0,
    0,
    2 / height,
    0,
    0,
    0,
    0,
    -2 / (far - near),
    0,
    0,
    0,
    -(far + near) / (far - near),
    1,
  ]);
  if (result.some((v) => !Number.isFinite(v)))
    throw new RangeError('Orthographic camera projection exceeds GPU range.');
  return result;
}

function perspective(
  fov: number,
  aspect: number,
  near: number,
  far: number,
): Mat4 {
  const f = 1 / Math.tan(fov / 2);
  const range = 1 / (near - far);
  return new Float32Array([
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) * range,
    -1,
    0,
    0,
    2 * far * near * range,
    0,
  ]);
}


/** Shared by Scene resource demand and actual GPU drawing. No window/GPU state. */
export function viewportCamera(snapshot: RuntimeRenderSnapshot, width: number, height: number, editorNavigation?: ViewportNavigation) {
  const camera =
    snapshot.payload.cameras.find(
      (candidate) => candidate.space === '3d' && candidate.primary,
    ) ?? snapshot.payload.cameras.find((candidate) => candidate.space === '3d');
  return viewportCameraFromProjection(camera, width, height, editorNavigation);
}

/** Native EngineView receives only its admitted camera, never a second TS scene projection. */
export function viewportCameraFromProjection(camera: RuntimeCameraProjection | null | undefined, width: number, height: number, editorNavigation?: ViewportNavigation) {
  const affineCamera =
    camera?.worldMatrix === undefined
      ? undefined
      : affineCamera3d(camera.worldMatrix);
  const suppliedCameraTransform = camera?.transform3d ?? {
    position: [0, 6, 12],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
  };
  const baseCameraTransform = affineCamera
    ? { ...suppliedCameraTransform, position: affineCamera.position }
    : suppliedCameraTransform;
  const navigation = editorNavigation ?? {
    yaw: 0,
    pitch: 0,
    distance: 1,
    panX: 0,
    panY: 0,
  };
  const yawHalf = navigation.yaw / 2;
  const pitchHalf = navigation.pitch / 2;
  const navigationRotation = multiplyQuaternion(
    [0, Math.sin(yawHalf), 0, Math.cos(yawHalf)],
    [Math.sin(pitchHalf), 0, 0, Math.cos(pitchHalf)],
  );
  const cameraTransform: RuntimeTransform3D = {
    position: [
      baseCameraTransform.position[0] * navigation.distance + navigation.panX,
      baseCameraTransform.position[1] * navigation.distance + navigation.panY,
      baseCameraTransform.position[2] * navigation.distance,
    ],
    rotation: multiplyQuaternion(
      baseCameraTransform.rotation,
      navigationRotation,
    ),
    scale: baseCameraTransform.scale,
  };
  const view = camera?.worldMatrix !== undefined
      ? navigation.yaw === 0 &&
        navigation.pitch === 0 &&
        navigation.distance === 1 &&
        navigation.panX === 0 &&
        navigation.panY === 0
        ? affineCamera!.view
        : affineCamera3d(camera.worldMatrix, {
            rotation: navigationRotation,
            position: cameraTransform.position,
          }).view
      : viewMatrix(cameraTransform);
  const viewProjection = multiply(
    camera?.orthographicHeight !== undefined
      ? orthographic(
          camera.orthographicHeight,
          width / Math.max(1, height),
          camera.near ?? 0.1,
          camera.far ?? 1000,
        )
      : perspective(
          camera?.verticalFovRadians ?? Math.PI / 3,
          width / Math.max(1, height),
          camera?.near ?? 0.1,
          camera?.far ?? 1_000,
        ),
    view,
  );
  return { camera, affineCamera, cameraTransform, view, viewProjection };
}
