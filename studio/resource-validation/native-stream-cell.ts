import { ProjectError } from "../contracts/project.ts";
import type {
  SceneObjectDocument,
  SceneDocument,
} from "../contracts/scene-documents.ts";
const type = "render:stream-cell";
function fail(message: string): never {
  throw new ProjectError("NATIVE_STREAM_CELL_INVALID", message);
}
export function selectedStreamCell(object: SceneObjectDocument) {
  const rows = object.components.filter((c) => c.type === type);
  if (!rows.length) return;
  if (rows.length !== 1) fail("One cell membership per object.");
  const c = rows[0]!,
    v = c.data;
  if (
    Object.keys(v).sort().join() !==
      "cell,loadDistance,max,min,unloadDistance,version" ||
    v.version !== "native-static-stream-cell/1" ||
    typeof v.cell !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9:._/-]{0,159}$/.test(v.cell)
  )
    fail("Exact versioned cell identity required.");
  for (const key of ["min", "max"]) {
    const p = v[key] as Record<string, unknown>;
    if (
      !p ||
      Object.keys(p).sort().join() !== "x,y,z" ||
      Object.values(p).some(
        (n) =>
          typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > 100000,
      )
    )
      fail("Finite bounded world AABB required.");
  }
  const lo = v.min as Record<string, number>,
    hi = v.max as Record<string, number>;
  if (["x", "y", "z"].some((k) => lo[k]! >= hi[k]!))
    fail("Nonempty AABB required.");
  if (
    typeof v.loadDistance !== "number" ||
    typeof v.unloadDistance !== "number" ||
    !Number.isFinite(v.loadDistance) ||
    !Number.isFinite(v.unloadDistance) ||
    v.loadDistance < 1 ||
    v.unloadDistance <= v.loadDistance ||
    v.unloadDistance > 100000
  )
    fail("Finite load < unload distances required.");
  if (
    object.components.filter((c) => c.type === "render:mesh3d" && c.enabled)
      .length !== 1 ||
    object.components.some(
      (c) =>
        c.type.startsWith("animation:") ||
        [
          "render:animation",
          "render:burst3d",
          "render:mesh-variants",
          "render:water-interaction",
          "terrain:surface",
          "render:point-light",
          "render:directional-light",
          "render:camera3d",
        ].includes(c.type),
    )
  )
    fail("One static mesh, without dynamic effects, lights or cameras.");
  return v;
}
export function validateStreamCells(scene: SceneDocument) {
  const cells = new Map<string, string>();
  let members = 0;
  for (const object of scene.objects) {
    const v = selectedStreamCell(object);
    if (!v) continue;
    if (scene.space === "2d") fail("3D scene required.");
    const canonical = JSON.stringify([
        ...[v.min, v.max].map((b) =>
          ["x", "y", "z"].map((k) => (b as Record<string, unknown>)[k]),
        ),
        v.loadDistance,
        v.unloadDistance,
      ]),
      id = v.cell as string;
    if (cells.has(id) && cells.get(id) !== canonical)
      fail("Conflicting definitions for " + id);
    cells.set(id, canonical);
    if (++members > 4096 || cells.size > 256)
      fail("256 cells / 4096 members maximum.");
  }
}
