import descriptor from "../../schemas/native-environment-component.json" with { type: "json" };
import type { RuntimeAssetReference } from "./runtime-session-protocol.ts";
export const NATIVE_ENVIRONMENT_DESCRIPTOR = descriptor;
export type NativeEnvironment = {
  version: "native-environment/1";
  image: RuntimeAssetReference;
  intensity: number;
  rotationDegrees: number;
  tint: readonly [number, number, number];
};
