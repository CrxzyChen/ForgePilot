import assert from "node:assert/strict";
import { test } from "node:test";
import { compileNativePhysicsResidency } from "./native-physics-residency.ts";
import type { NativeCompiledPhysics } from "../contracts/compiled-project.ts";
const physics: NativeCompiledPhysics["physics"] = {
  version: "native-physics/4",
  world: {
    dimension: "3d",
    gravity: [0, -9.81, 0],
    capacity: 8,
    bodies: ["focus", "rock", "shed"].map((name, i) => ({
      id: `test:${name}`,
      transform: { object: `test:${name}`, component: "test:transform" },
      motion: i ? "fixed" : "kinematic",
      velocity: [0, 0, 0],
      shape: { kind: "box", half_extents: [1, 1, 1] },
      density: 1,
      restitution: 0,
      friction: 0.5,
      sensor: false,
      memberships: 1,
      filter: 1,
      collider: { offset: [0, 0, 0] },
    })),
  },
};
const source = {
  version: "native-physics-residency/1",
  focus: "test:focus",
  radius: 32,
  max_resident_bodies: 8,
  cells: [
    { id: "cell:a", bodies: ["test:rock"], requires: ["cell:b"] },
    { id: "cell:b", bodies: ["test:shed"], requires: ["cell:a"] },
  ],
  pinned: [],
};
void test("physics residency admits cyclic semantic dependencies and rejects unsupported or broken references", () => {
  const compile = (
    s: unknown,
    v = "game-project/10",
    p: typeof physics | undefined = physics,
  ) => compileNativePhysicsResidency(s, v, p);
  assert.deepEqual(compile(source), source);
  assert.equal(compile(undefined), undefined);
  const bad = [
    { ...source, version: "native-physics-residency/2" },
    { ...source, focus: "test:missing" },
    { ...source, radius: NaN },
    { ...source, max_resident_bodies: 9 },
    { ...source, pinned: ["cell:missing"] },
    { ...source, unexpected: true },
    { ...source, cells: [{ ...source.cells[0], bodies: ["test:focus"] }] },
    { ...source, cells: [{ ...source.cells[0], requires: ["cell:missing"] }] },
    {
      ...source,
      cells: [
        ...source.cells,
        { id: "cell:c", bodies: ["test:rock"], requires: [] },
      ],
    },
    { ...source, cells: Array(257).fill(source.cells[0]) },
  ];
  for (const s of bad) assert.throws(() => compile(s), /Requires Project10/);
  assert.throws(() => compile(source, "game-project/9"), /Requires Project10/);
  assert.throws(
    () => compileNativePhysicsResidency(source, "game-project/10", undefined),
    /Requires Project10/,
  );
  assert.throws(
    () =>
      compile(source, "game-project/10", {
        ...physics,
        world: { ...physics.world, dimension: "2d" },
      }),
    /Requires Project10/,
  );
});
