import { compileRegionalNavigation } from "./native-navigation-regional.ts";
import { compileSelectedNavigation } from "./native-navigation-selected.ts";
import { deferredSchemaValidator } from "../resource-validation/deferred-schema-validator.ts";
import type {
  NativeNavigationSource,
  NativeNavigationRegions,
  NativeNavigationRegionGraph,
} from "../contracts/compiled-project.ts";
import { Ajv2020 } from "ajv/dist/2020.js";
import schema from "../../schemas/native-navigation-source.schema.json" with { type: "json" };
import { ProjectError } from "../contracts/project.ts";
import type { NativeScenePhysics } from "./native-scene-physics.ts";
import type { NativeCompiledPhysics } from "../contracts/compiled-project.ts";
const validate = deferredSchemaValidator(() =>
  new Ajv2020({ allErrors: true, strict: true }).compile(schema),
);
function fail(code: string, detail: string): never {
  throw new ProjectError(code, detail);
}
export function nativeNavigationSelection(
  value: unknown,
  version: unknown,
  physics?: NativeScenePhysics,
) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value))
    fail("NATIVE_NAVIGATION_SELECTION", "Expected navigation selection.");
  const v = value as Record<string, unknown>;
  if (
    Object.keys(v).some((k) => !["version", "source"].includes(k)) ||
    !["native-scene-navigation/1","native-scene-navigation/2","native-scene-navigation/3"].includes(String(v.version)) ||
    ![
      "game-project/7",
      "game-project/8",
      "game-project/9",
      "game-project/10",
    ].includes(String(version)) ||
    (!physics || (v.version !== "native-scene-navigation/2" && physics.dimension !== "3d"))
  ) {
    fail(
      "NATIVE_NAVIGATION_SELECTION",
      "Navigation requires /7 or /8 with selected 3D physics.",
    );
  }
  if (
    typeof v.source !== "string" ||
    v.source.length > 256 ||
    !v.source.endsWith(".json") ||
    v.source.startsWith("/") ||
    // eslint-disable-next-line no-control-regex -- Portable SDK paths intentionally reject ASCII controls.
    /[\\:\x00-\x1f]/u.test(v.source) ||
    v.source.split("/").some((p) => !p || p === ".." || p === "../runtime")
  ) {
    fail(
      "NATIVE_NAVIGATION_PATH",
      "Expected portable project-relative JSON source.",
    );
  }
  return { version: v.version as "native-scene-navigation/1" | "native-scene-navigation/2" | "native-scene-navigation/3", source: v.source };
}
export function compileNativeNavigation(
  value: unknown,
  physics?: NativeCompiledPhysics["physics"],
  systems: readonly string[] = [],
  projectVersion?: unknown,
  selection: "native-scene-navigation/1" | "native-scene-navigation/2" | "native-scene-navigation/3" = "native-scene-navigation/1",
): NativeNavigationSource {
  if(selection === "native-scene-navigation/3")return compileRegionalNavigation(value,physics,projectVersion,validateNavigationSource);
  if(selection === "native-scene-navigation/2")return compileSelectedNavigation(value,physics,systems,projectVersion,compileNativeNavigation);
  if (!validate.validate(value))
    fail("NATIVE_NAVIGATION_SOURCE", JSON.stringify(validate.validate.errors));
  const source = value as Exclude<NativeNavigationSource,{version:"native-navigation/3"}>;
  if (
    source.version === "native-navigation/2" &&
    ![
      "game-project/7",
      "game-project/8",
      "game-project/9",
      "game-project/10",
    ].includes(String(projectVersion))
  )
    fail(
      "NATIVE_NAVIGATION_SELECTION",
      "Regional navigation requires an explicit supported Project7–10 selection.",
    );
  if (source.obstacle_writers?.some((id) => !systems.includes(id)))
    fail(
      "NATIVE_NAVIGATION_WRITERS",
      "Obstacle writers must identify installed systems.",
    );
  return validateNavigationSource(source,physics);
}
function validateNavigationSource(source:Exclude<NativeNavigationSource,{version:"native-navigation/3"}>,physics:NativeCompiledPhysics["physics"]|undefined):NativeNavigationSource {
  const c = source.config;
  const geometries =
    source.version === "native-navigation/1"
      ? [source.geometry]
      : source.regions.regions.map((r) => r.geometry);
  for (const g of geometries) {
    if (
      c.radius < c.cell_size ||
      c.height < 3 * c.cell_height ||
      c.climb > c.height ||
      (g.areas && g.areas.length !== 0 && g.areas.length !== g.triangles.length)
    )
      fail(
        "NATIVE_NAVIGATION_SOURCE",
        "Inconsistent generation configuration.",
      );
    for (const indices of g.triangles) {
      const p = indices.map((i) => g.vertices[i]);
      if (p.some((v) => !v))
        fail("NATIVE_NAVIGATION_SOURCE", "Triangle index outside source.");
      const a = p[1]!.map((v, i) => v - p[0]![i]!);
      const b = p[2]!.map((v, i) => v - p[0]![i]!);
      const cross = [
        a[1]! * b[2]! - a[2]! * b[1]!,
        a[2]! * b[0]! - a[0]! * b[2]!,
        a[0]! * b[1]! - a[1]! * b[0]!,
      ];
      if (cross.reduce((sum, v) => sum + v * v, 0) <= 1e-12)
        fail("NATIVE_NAVIGATION_SOURCE", "Degenerate triangle.");
    }
  }
  if (source.version === "native-navigation/2" || source.version === "native-navigation/4") validateRegions(source.regions);
  if (physics?.world.dimension !== "3d")
    fail("NATIVE_NAVIGATION_SELECTION", "3D physics required.");
  const bodies = new Map(physics.world.bodies.map((b) => [b.id, b]));
  const ids = new Set<string>(),
    usedBodies = new Set<string>();
  for (const a of source.agents) {
    const b = bodies.get(a.body);
    if (
      ids.has(a.id) ||
      usedBodies.has(a.body) ||
      !b ||
      b.motion !== "kinematic" ||
      b.sensor ||
      b.shape.kind !== "capsule" ||
      b.collider.offset.some((v) => v !== 0) ||
      (b.shape.kind === "capsule" &&
        (c.radius < b.shape.radius ||
          c.height < 2 * (b.shape.radius + b.shape.half_height)))
    ) {
      fail(
        "NATIVE_NAVIGATION_AGENT",
        "Agent requires a unique centered kinematic capsule fitting the navigation dimensions.",
      );
    }
    ids.add(a.id);
    usedBodies.add(a.body);
  }
  return source;
}

function validateRegions(source: NativeNavigationRegions | NativeNavigationRegionGraph) {
  const ids = new Map<string, { min: number[]; max: number[] }>();
  let vertices = 0,
    triangles = 0;
  for (const region of source.regions) {
    if (ids.has(region.id))
      fail("NATIVE_NAVIGATION_REGION_ID", "Duplicate region ID.");
    vertices += region.geometry.vertices.length;
    triangles += region.geometry.triangles.length;
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity];
    for (const point of region.geometry.vertices)
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i]!, point[i]!);
        max[i] = Math.max(max[i]!, point[i]!);
      }
    ids.set(region.id, { min, max });
  }
  if (vertices > 65536 || triangles > 131072)
    fail(
      "NATIVE_NAVIGATION_REGION_BUDGET",
      "Aggregate source geometry exceeds the declared limit.",
    );
  const portals = new Set<string>();
  for (const portal of source.portals) {
    if (portals.has(portal.id))
      fail("NATIVE_NAVIGATION_REGION_ID", "Duplicate portal ID.");
    portals.add(portal.id);
    for (const id of portal.regions) {
      const bounds = ids.get(id);
      if (!bounds)
        fail("NATIVE_NAVIGATION_REGION_REFERENCE", "Unknown portal region.");
      if (
        portal.position.some(
          (p, i) =>
            p < bounds.min[i]! - [0.1, 0.3, 0.1][i]! ||
            p > bounds.max[i]! + [0.1, 0.3, 0.1][i]!,
        )
      )
        fail(
          "NATIVE_NAVIGATION_REGION_PORTAL",
          "The shared portal must lie within both region bounds; runtime still validates actual walkability.",
        );
    }
  }
}
