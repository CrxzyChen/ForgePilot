import { ProjectError } from "../contracts/project.ts";
import type { SceneObjectDocument } from "../contracts/scene-documents.ts";
import {
  NATIVE_BURST3D_DESCRIPTOR,
  type Burst3D,
} from "../contracts/native-burst3d.ts";
export const BURST3D_TYPE = NATIVE_BURST3D_DESCRIPTOR.type;
function invalid(): never {
  throw new ProjectError(
    "NATIVE_BURST3D_INVALID",
    "Expected bounded native-burst3d/4 (120 ticks), /5 (1800 ticks) or /6 (3600 ticks, zero alpha endpoints) on a static mesh, without camera, animation, LOD or material override.",
  );
}
export function parseBurst3D(value: unknown): Burst3D {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== NATIVE_BURST3D_DESCRIPTOR.fields.length)
    invalid();
  for (const field of NATIVE_BURST3D_DESCRIPTOR.fields) {
    const x = v[field.name],
      c = field.constraints;
    const number = (n: unknown): n is number =>
      typeof n === "number" &&
      Number.isFinite(n) &&
      n >= (c?.minimum ?? -Infinity) &&
      n <= (c?.maximum ?? Infinity);
    if (field.type === "number" && !number(x)) invalid();
    if (
      field.type === "string" &&
      (!Array.isArray(c?.enum) || !(c.enum as unknown[]).includes(x))
    )
      invalid();
    if (field.type === "boolean" && typeof x !== "boolean") invalid();
    if (field.type === "vec3") {
      if (!x || typeof x !== "object" || Array.isArray(x)) invalid();
      const p = x as Record<string, unknown>;
      if (
        Object.keys(p).length !== 3 ||
        !["x", "y", "z"].every((k) => number(p[k]))
      )
        invalid();
    }
  }
  for (const key of [
    "startTick",
    "durationTicks",
    "delayTicks",
    "count",
    "maxBursts",
    "seed",
    "atlasColumns",
    "atlasRows",
    "atlasFrames",
  ])
    if (!Number.isSafeInteger(v[key])) invalid();
  if (
    (v.atlasFrames as number) >
    (v.atlasColumns as number) * (v.atlasRows as number)
  )
    invalid();
  if (
    v.surface === "mesh" &&
    (v.facing !== "mesh" ||
      v.atlasColumns !== 1 ||
      v.atlasRows !== 1 ||
      v.atlasFrames !== 1)
  )
    invalid();
  const direction = v.direction as { x: number; y: number; z: number };
  if (
    (v.count as number) * (v.maxBursts as number) > (v.version === "native-burst3d/6" ? 64 : 16) ||
    (v.detachOnTrigger ? v.worldSpace : v.maxBursts !== 1) ||
    (v.delayTicks as number) + (v.durationTicks as number) >
      (v.version === "native-burst3d/6" ? 3600 : v.version === "native-burst3d/5" ? 1800 : 120) ||
    (v.version === "native-burst3d/6" && ((v.alphaCurve as Record<string, unknown>).x !== 0 || (v.alphaCurve as Record<string, unknown>).z !== 0)) ||
    direction.x ** 2 + direction.y ** 2 + direction.z ** 2 < 0.000001 ||
    (v.facing === "directional" &&
      (v.rotation !== 0 || v.angularVelocity !== 0)) ||
    (v.surface === "mesh" && (v.frameBlend || v.lighting !== "unlit"))
  )
    invalid();
  return structuredClone(v) as Burst3D;
}
export function selectedBurst3D(
  object: SceneObjectDocument,
): Burst3D | undefined {
  const entries = object.components.filter((c) => c.type === BURST3D_TYPE);
  if (!entries.length) return;
  if (
    entries.length !== 1 ||
    object.components.filter((c) => c.type === "render:mesh3d").length !== 1 ||
    object.components.some((c) =>
      [
        "render:animation",
        "render:mesh-lod",
        "render:material",
        "render:camera3d",
        "render:camera2d",
        "render:directional-light",
      ].includes(c.type),
    )
  )
    invalid();
  const burst = parseBurst3D(entries[0]!.data);
  if (burst.detachOnTrigger && object.components.some(c => c.type === "render:point-light")) invalid();
  return entries[0]!.enabled ? burst : { ...burst, startTick: -1 };
}
