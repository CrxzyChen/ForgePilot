import type { NativeControllerRenderWirePatch, NativeRenderPatchDelivery, NativeRenderPatch } from './session-data.ts';

/** Private ordered Worker channel; never a guest SDK or native-process DTO. */
export type NativeWorkerControllerDelivery = NativeRenderPatchDelivery | {
  version: 'native-worker-controller-layout/1';
  serial: number;
  delivery: NativeControllerRenderWirePatch;
} | {
  version: 'native-worker-controller-layout-reuse/1';
  serial: number;
  layoutSerial: number;
  patch: NativeRenderPatch;
  session: string;
  revision: string;
  tick: number;
  values: ArrayBuffer;
};

export type NativeWorkerRenderFieldUpdate = {
  id: string;
  keys: string[];
  values: Record<string, unknown>;
};
export type NativeWorkerRenderFields = {
  version: 'native-worker-render-fields/1';
  serial: number;
  baseSerial: number;
  owner: string;
  delivery: NativeWorkerControllerDelivery;
  updates: Record<'cameras' | 'drawables' | 'lights' | 'resources', NativeWorkerRenderFieldUpdate[]>;
};
export type NativeWorkerRenderDelivery = NativeWorkerControllerDelivery | NativeWorkerRenderFields;
