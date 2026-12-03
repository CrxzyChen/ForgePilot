import assert from "node:assert/strict";
import { test } from "node:test";
import { compileNativeNavigation } from "./native-navigation.ts";
import type { NativeCompiledPhysics } from "../contracts/compiled-project.ts";

const physics: NativeCompiledPhysics["physics"] = {
  version: "native-physics/4",
  world: { dimension: "3d", gravity: [0, -9.81, 0], capacity: 8, bodies: [] },
};
const geometry = {
  vertices: [
    [0, 0, 0],
    [0, 0, 8],
    [8, 0, 0],
    [8, 0, 8],
  ],
  triangles: [
    [0, 1, 2],
    [2, 1, 3],
  ],
};
const config = {
  radius: 0.3,
  height: 1.8,
  cell_size: 0.15,
  cell_height: 0.1,
  climb: 0.2,
  slope_degrees: 45,
};
const source = {
  version: "native-navigation/2",
  id: "navigation:test",
  config,
  agents: [],
  regions: {
    version: "native-navigation-regions/1",
    max_resident: 1,
    regions: [
      { id: "region:a", geometry },
      { id: "region:b", geometry },
    ],
    portals: [
      {
        id: "portal:ab",
        regions: ["region:a", "region:b"],
        position: [4, 0.1, 4],
      },
    ],
  },
};
void test("regional navigation compiler keeps version, semantic dependencies, source limits and exclusive geometry ownership", () => {
  const compile = (s: unknown, version = "game-project/10") =>
    compileNativeNavigation(s, physics, [], version);
  assert.deepEqual(compile(source), source);
  assert.throws(() => compile(source, "game-project/6"), /Project7/);
  const single = {
    version: "native-navigation/1",
    id: "navigation:single",
    config,
    geometry,
    agents: [],
  };
  assert.deepEqual(compile(single, "game-project/7"), single);
  for (const mutate of [
    (s: typeof source) => {
      s.regions.max_resident = 0;
    },
    (s: typeof source) => {
      s.regions.max_resident = 9;
    },
    (s: typeof source) => {
      s.regions.regions[1]!.id = "region:a";
    },
    (s: typeof source) => {
      s.regions.portals[0]!.regions[1] = "region:unknown";
    },
    (s: typeof source) => {
      s.regions.portals[0]!.position[0] = 40;
    },
    (s: typeof source) => {
      s.regions.regions[0]!.geometry.triangles[0]![0] = 999;
    },
  ]) {
    const candidate = structuredClone(source);
    mutate(candidate);
    assert.throws(() => compile(candidate));
  }
  assert.throws(() => compile({ ...source, geometry }));
  assert.throws(() => compile({ ...source, obstacle_writers: ["system:a"] }));
  assert.throws(() =>
    compile({
      ...source,
      regions: { ...source.regions, version: "native-navigation-regions/2" },
    }),
  );
});
