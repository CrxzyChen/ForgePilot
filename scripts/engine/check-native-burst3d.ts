import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createPointLightProject } from "./point-light-project-fixture.ts";
import { NATIVE_BURST3D_DESCRIPTOR } from "../../studio/contracts/native-burst3d.ts";
import { selectedBurst3D } from "../../studio/resource-validation/native-burst3d.ts";
import { prepareNativeProjectDefinition } from "../../studio/compiler/native-project-loader.ts";
import { prepareNativePlayerPackage } from "../../studio/workspace/player-build-service.ts";
import { NativeProjectSession } from "../../studio/workspace/project-session-service.ts";
import { NativePreviewService } from "../../studio/workspace/native-preview-service.ts";
import { exportModelGlb } from "../../studio/model/model-glb.ts";
import { createHash } from "node:crypto";
import { readRgbaCapture } from "../fixtures/read-rgba-capture.ts";
import { modelPng } from "../fixtures/model-png.ts";

const output = mkdtempSync(resolve("artifacts/native-burst3d-"));
const fixture = createPointLightProject(output);
const spriteMode = process.argv.includes("--sprites");
const { root, scene, manifest, put } = fixture;
assert.match(
  readFileSync(
    join(
      root,
      ".agents/skills/author-gameplay-feature/references/render-animation.md",
    ),
    "utf8",
  ),
  /native-burst3d\/4/,
);
const burst = Object.fromEntries(
  NATIVE_BURST3D_DESCRIPTOR.fields.map((f) => [
    f.name,
    structuredClone(f.default),
  ]),
);
Object.assign(burst, {
  durationTicks: 60,
  count: 3,
  velocity: { x: 1, y: 0, z: 0 },
  spread: 0,
  scaleCurve: { x: 1, y: 1, z: 1 },
});
if (spriteMode)
  Object.assign(burst, {
    surface: "alpha",
    facing: "billboard",
    atlasColumns: 2,
    atlasRows: 2,
    atlasFrames: 4,
  });
scene.objects = scene.objects.filter((o) =>
  ["fixture:mesh", "fixture:camera"].includes(o.id),
);
const mesh = scene.objects.find((o) => o.id === "fixture:mesh")!;
mesh.components = mesh.components.filter((c) => c.type !== "render:material");
mesh.components.push({
  id: "instance:burst",
  type: "render:burst3d",
  enabled: true,
  data: burst,
});
mesh.components.push({
  id: "instance:point-light",
  type: "render:point-light",
  enabled: true,
  data: { color: "#ffb05a", intensity: 8, radius: 6 },
});
manifest.builtin_components.push("render:burst3d");
manifest.systems[0].writable = mesh.components.map((c) => ({
  object: mesh.id,
  component: c.id,
}));
// A single write, then no world changes: the display clock must still expire the burst.
put(
  "scripts/light.ts",
  `import {defineSystem} from '@aigame/sdk'; export const update=defineSystem({onFixedUpdate(c){if(c.tick===1)c.writeField('fixture:mesh','instance:burst','/startTick',c.tick+1);}});`,
);
const recipe = {
  schemaVersion: "1.1.0",
  generatorVersion: "forgepilot-static-2",
  modelId: "model:burst-fixture",
  name: "Burst fixture",
  units: "meters",
  coordinateSystem: "right-handed-y-up",
  parameters: [],
  materials: [
    {
      id: "material:burst",
      name: "Transparent emissive",
      baseColor: [1, 0.25, 0.02, 0.8],
      emissiveFactor: [1, 0.2, 0],
      alphaMode: "BLEND",
      doubleSided: true,
    },
  ],
  parts: [
    {
      id: "part:quad",
      name: "Quad",
      parentId: null,
      materialId: "material:burst",
      geometry: spriteMode
        ? { kind: "plane", size: [1, 1] }
        : { kind: "box", size: [1, 1, 0.01] },
      transform: {
        translation: [0, 0, 0],
        rotation: spriteMode
          ? [Math.SQRT1_2, 0, 0, Math.SQRT1_2]
          : [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const images = new Map<string, { bytes: Buffer; mimeType: "image/png" }>();
if (spriteMode) {
  Object.assign(recipe.materials[0]!, {
    baseColor: [1, 1, 1, 1],
    baseColorTexture: { resourceId: "fixture:atlas" },
  });
  images.set("fixture:atlas", {
    mimeType: "image/png",
    bytes: modelPng(16, 200, 16, [255, 0, 0], (x, y) =>
      y < 8
        ? x < 8
          ? [255, 0, 0]
          : [0, 255, 0]
        : x < 8
          ? [0, 0, 255]
          : [255, 255, 255],
    ),
  });
}
const glb = Buffer.from(
  exportModelGlb(JSON.stringify(recipe), {
    images,
    inspectorExecutable: resolve("target/debug/ai-game-player.exe"),
  }).bytes,
);
writeFileSync(join(root, "assets/burst.glb"), glb);
const resource = {
  id: "fixture:mesh/burst",
  kind: "mesh",
  projectPath: "assets/burst.glb",
  sourceHash: createHash("sha256").update(glb).digest("hex"),
};
put("assets/runtime-catalog.json", {
  version: "native-resource-catalog/2",
  resources: [resource],
});
manifest.resource_catalog = "assets/runtime-catalog.json";
mesh.components.find((c) => c.type === "render:mesh3d")!.data.mesh =
  resource.id;
put(manifest.scene, scene);
put("scripts/runtime.json", manifest);
const save = (name: string, v: unknown) => {
  const p = join(output, name + ".json");
  writeFileSync(p, JSON.stringify(v, null, 2));
  return p;
};
save("fixture", { root, recipe });
const selected = selectedBurst3D(mesh);
assert(selected);
for (const [field, value] of [
  ["count", 1.5],
  ["count", 17],
  ["startTick", -2],
  ["seed", 2 ** 32],
  ["version", "native-burst3d/1"],
  ["atlasFrames", 65],
  ["facing", "unknown"],
]) {
  const bad = structuredClone(mesh);
  bad.components.find((c) => c.type === "render:burst3d")!.data[
    field as string
  ] = value;
  assert.throws(() => selectedBurst3D(bad));
}
const definition = prepareNativeProjectDefinition(root);
const built = prepareNativePlayerPackage(
  root,
  { id: "fixture:burst", name: "Native burst", version: "1" },
  definition.scenePath,
  "0.4.0-preview.1",
);
const packagePath = save("package", built.payload),
  exe = resolve("target/debug/ai-game-player.exe");
const session = await NativeProjectSession.open(
  root,
  resolve("target/debug/game-runtime.exe"),
  { render: true },
);
const captures: Array<{ tick: number; image: string }> = [];
try {
  for (let tick = 1; tick <= 62; tick++) {
    const result = await session.advance([[]]);
    assert.equal(result.failure, null);
    if ([2, 32, 62].includes(tick)) {
      const snapshot = session.renderSnapshot(1, tick);
      assert(snapshot);
      assert.equal(snapshot.payload.drawables[0]!.burst?.startTick, 2);
      const snapshotPath = save("snapshot-" + tick, snapshot),
        image = join(output, "frame-" + tick + ".png");
      const run = spawnSync(
        exe,
        [
          "--render-snapshot",
          snapshotPath,
          "--asset-root",
          root,
          "--output",
          image,
          "--width",
          "640",
          "--height",
          "360",
        ],
        { encoding: "utf8", windowsHide: true, timeout: 60000 },
      );
      save("render-" + tick, { status: run.status, stderr: run.stderr });
      assert.equal(run.status, 0, run.stderr);
      captures.push({ tick, image });
    }
  }
  const final = session.renderSnapshot(1, 62)!;
  const request = save("request", { ticks: 62, inputs: [] }),
    observation = join(output, "player.json");
  const run = spawnSync(
    exe,
    [
      "--package",
      packagePath,
      "--observe-runtime",
      observation,
      "--request",
      request,
    ],
    {
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  save("player-process", { status: run.status, stderr: run.stderr });
  assert.equal(run.status, 0, run.stderr);
  const observed = JSON.parse(readFileSync(observation, "utf8"));
  assert.equal(observed.status, "completed");
  assert.deepEqual(observed.renderSnapshot.payload, final.payload);
} finally {
  await session.close();
  assert.equal(session.transportResidency.childProcesses, 0);
}
const energy = captures.map(({ image }) => {
  const c = readRgbaCapture(image);
  return c.pixels.reduce(
    (s: number, n: number, i: number) => s + (i % 4 === 3 ? 0 : n),
    0,
  );
});
if (spriteMode) {
  const sums = captures.slice(0, 2).map(({ image }) => {
    const capture = readRgbaCapture(image),
      rgb = [0, 0, 0];
    capture.pixels.forEach((v, i) => {
      if (i % 4 !== 3) rgb[i % 4]! += v;
    });
    return rgb;
  });
  assert(sums[0]![0]! > sums[0]![2]! * 2, "First atlas frame must be red");
  assert(sums[1]![2]! > sums[1]![0]! * 2, "Half-life atlas frame must be blue");
  save("atlas-pixels", sums);
}
assert(
  energy[0]! > energy[1]! && energy[1]! > energy[2]!,
  JSON.stringify(energy),
);
const previews = join(output, "preview");
mkdirSync(previews);
const service = new NativePreviewService({
  projectRoot: root,
  executable: exe,
  observation: {
    version: "native-game-host-observation/1",
    frames: 120,
    directory: previews,
  },
});
try {
  const start = await service.execute("player.preview.start", {});
  assert.equal(start.status, "running");
  await new Promise((r) => setTimeout(r, 500));
  const paused = await service.execute("player.preview.pause", {});
  assert.equal(paused.status, "paused");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(
    (await service.execute("player.preview.pause", {})).tick,
    paused.tick,
  );
  const resumed = await service.execute("player.preview.resume", {});
  assert.equal(resumed.status, "running");
  await new Promise((r) => setTimeout(r, 1500));
  const restarted = await service.execute("player.preview.restart", {});
  assert.equal(restarted.status, "running");
  await new Promise((r) => setTimeout(r, 300));
  const stopped = await service.execute("player.preview.stop", {});
  assert(stopped.processRetired);
  assert.equal(stopped.error, null);
  save("lifecycle", { start, paused, resumed, restarted, stopped });
} finally {
  await service.dispose();
}
save("result", {
  status: "passed",
  surface: spriteMode ? "alpha-atlas-billboard" : "mesh",
  root,
  captures,
  energy,
  assertions: [
    "single-write then no world updates",
    "compiler/Studio projection and native Player parity",
    "GPU fade and expiry",
    "ordinary Studio preview pause/resume/restart/stop",
  ],
  performance: "not qualified",
});
console.log(output);
