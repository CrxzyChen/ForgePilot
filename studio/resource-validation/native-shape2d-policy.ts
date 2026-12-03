import { ProjectError } from "../contracts/project.ts";
import type { SceneComponentDocument } from "../contracts/scene-documents.ts";
import { NATIVE_SHAPE2D_DESCRIPTOR } from "../contracts/native-shape2d-descriptor.ts";

/** Bounded local values; no resources, geometry or renderer state. */
export function selectedNativeShape(component: SceneComponentDocument) {
  const data = component.data;
  const fail = (): never => {
    throw new ProjectError(
      "NATIVE_RENDER_SHAPE_INVALID",
      "Selected shape requires the four rectangle fields and bounded GPU values.",
    );
  };
  if (
    Object.keys(data).length !== 4 ||
    Object.keys(data).some(
      (k) => !NATIVE_SHAPE2D_DESCRIPTOR.fields.some((f) => f.name === k),
    ) ||
    data.shape !== "rectangle"
  )
    fail();
  const size = data.size;
  if (!size || typeof size !== "object" || Array.isArray(size)) return fail();
  const v = size as Record<string, unknown>;
  if (
    Object.keys(v).length !== 2 ||
    Object.keys(v).some((k) => k !== "x" && k !== "y") ||
    [v.x, v.y].some(
      (n) =>
        typeof n !== "number" ||
        !Number.isFinite(n) ||
        !Number.isFinite(Math.fround(n)) ||
        n < 0.001 ||
        n > 100000,
    )
  )
    fail();
  if (
    typeof data.color !== "string" ||
    !/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu.test(data.color) ||
    typeof data.layer !== "number" ||
    !Number.isFinite(data.layer) ||
    !Number.isFinite(Math.fround(data.layer)) ||
    Math.abs(data.layer) > 1000000
  )
    fail();
}
