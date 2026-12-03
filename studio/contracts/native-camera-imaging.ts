import descriptor from '../../schemas/native-camera-imaging-component.json' with { type: 'json' };
export const NATIVE_CAMERA_IMAGING_DESCRIPTOR = descriptor;
export type CameraImaging = {
  version: 'native-camera-imaging/1';
  exposureEV: number;
  toneMapping: 'linear' | 'reinhard';
};
