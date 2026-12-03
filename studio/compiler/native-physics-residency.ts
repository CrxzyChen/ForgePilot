import { ProjectError } from "../contracts/project.ts";
import type { NativeCompiledPhysics } from "../contracts/compiled-project.ts";
import type { NativePhysicsResidencySource } from "../contracts/native-physics-residency.ts";

/** Admission of semantic references; actual shape bounds and required closure belong to Runtime. */
export function compileNativePhysicsResidency(
  value: unknown,
  version: unknown,
  physics: NativeCompiledPhysics["physics"] | undefined,
): NativePhysicsResidencySource | undefined {
  if (value === undefined) return undefined;
  const fail = (): never => {
    throw new ProjectError(
      "NATIVE_PHYSICS_RESIDENCY_INVALID",
      "Requires Project10 3D physics, bounded fixed-body regions and valid semantic references.",
    );
  };
  const record = (v: unknown): Record<string, unknown> =>
    v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : fail();
  const keys = (v: Record<string, unknown>, names: string[]) => {
    if (
      Object.keys(v).length !== names.length ||
      names.some((n) => !Object.hasOwn(v, n))
    )
      fail();
  };
  const id = (v: unknown): v is string =>
    typeof v === "string" &&
    v.length <= 256 &&
    /^[A-Za-z0-9_./-]+:[A-Za-z0-9_:./-]+$/.test(v);
  const refs = (v: unknown, max: number): string[] =>
    Array.isArray(v) &&
    v.length <= max &&
    v.every(id) &&
    new Set(v).size === v.length
      ? (v as string[])
      : fail();
  const s = record(value);
  keys(s, [
    "version",
    "focus",
    "radius",
    "max_resident_bodies",
    "cells",
    "pinned",
  ]);
  if (
    version !== "game-project/10" ||
    !physics ||
    (physics.joints?.length ?? 0) > 0 ||
    physics.world.dimension !== "3d" ||
    s.version !== "native-physics-residency/1" ||
    !id(s.focus) ||
    !physics.world.bodies.some((b) => b.id === s.focus) ||
    typeof s.radius !== "number" ||
    !Number.isFinite(s.radius) ||
    s.radius < 1 ||
    s.radius > 10000 ||
    typeof s.max_resident_bodies !== "number" ||
    !Number.isInteger(s.max_resident_bodies) ||
    s.max_resident_bodies < 1 ||
    s.max_resident_bodies > physics.world.capacity
  )
    fail();
  if (!Array.isArray(s.cells) || !s.cells.length || s.cells.length > 256)
    fail();
  const used = new Set<string>();
  const cells = (s.cells as unknown[]).map((v) => {
    const c = record(v);
    keys(c, ["id", "bodies", "requires"]);
    if (!id(c.id)) fail();
    const bodies = refs(c.bodies, 256);
    if (!bodies.length) fail();
    for (const name of bodies) {
      const body = physics!.world.bodies.find((b) => b.id === name);
      if (
        !body ||
        body.motion !== "fixed" ||
        body.sensor ||
        body.shape.kind === "heightfield" ||
        used.has(name)
      )
        fail();
      used.add(name);
    }
    return { id: c.id as string, bodies, requires: refs(c.requires, 32) };
  });
  const ids = new Set(cells.map((c) => c.id)),
    pinned = refs(s.pinned, 256);
  if (
    ids.size !== cells.length ||
    [...pinned, ...cells.flatMap((c) => c.requires)].some((id) => !ids.has(id))
  )
    fail();
  return {
    version: "native-physics-residency/1",
    focus: s.focus as string,
    radius: s.radius as number,
    max_resident_bodies: s.max_resident_bodies as number,
    cells,
    pinned,
  };
}
