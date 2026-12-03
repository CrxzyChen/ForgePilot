import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readRgbaCapture } from "../fixtures/read-rgba-capture.ts";
import { modelPng } from "../fixtures/model-png.ts";
import { exportModelGlb } from "../../studio/model/model-glb.ts";
const source = resolve(process.argv[2]!),
  fixture = JSON.parse(readFileSync(join(source, "fixture.json"), "utf8")),
  root = fixture.root;
const output = mkdtempSync(resolve("artifacts/burst3d-blend-"));
const template = JSON.parse(
  readFileSync(join(source, "snapshot-2.json"), "utf8"),
);
const results: Record<string, number[]> = {};
function render(name: string, snapshot: unknown) {
  const input = join(output, name + ".json"),
    image = join(output, name + ".png");
  writeFileSync(input, JSON.stringify(snapshot));
  const run = spawnSync(
    resolve("target/debug/ai-game-player.exe"),
    [
      "--render-snapshot",
      input,
      "--asset-root",
      root,
      "--output",
      image,
      "--width",
      "128",
      "--height",
      "128",
    ],
    { encoding: "utf8", windowsHide: true, timeout: 60000 },
  );
  assert.equal(run.status, 0, run.stderr);
  const pixels = readRgbaCapture(image).pixels;
  results[name] = Array.from(
    pixels.subarray((64 * 128 + 64) * 4, (64 * 128 + 64) * 4 + 4),
  );
}
function state() {
  const s = structuredClone(template),
    b = s.payload.drawables[0].burst;
  Object.assign(b, {
    count: 1,
    velocity: { x: 0, y: 0, z: 0 },
    alphaCurve: { x: 1, y: 1, z: 1 },
  });
  s.payload.lights = [];
  return s;
}
const mixed = state();
mixed.tick = 32;
mixed.payload.drawables[0].burst.frameBlend = true;
render("blend", mixed);
assert(
  results.blend[1] > 140 && results.blend[2] > 140 && results.blend[0] < 10,
  "Halfway must contain neighboring green and blue cells",
);
const dark = state();
dark.tick = 47;
dark.payload.drawables[0].burst.lighting = "scene";
dark.payload.lights = [
  {
    id: "fixture:sun",
    kind: "directional",
    direction: [0, 0, -1],
    color: [1, 1, 1, 1],
    intensity: 0,
    ambientIntensity: 0,
  },
];
render("dark", dark);
const ambient = structuredClone(dark);
ambient.payload.lights[0].ambientIntensity = 0.25;
render("ambient", ambient);
const sun = structuredClone(dark);
sun.payload.lights[0].intensity = 1;
render("sun", sun);
const point = structuredClone(dark);
point.payload.lights.push({
  id: "fixture:point",
  kind: "point",
  position: [0, 0, 1],
  color: [1, 0, 0, 1],
  radius: 4,
  intensity: 2,
  ambientIntensity: 0,
});
render("point", point);
assert(results.dark.slice(0, 3).every((c) => c === 0));
assert(results.ambient[0] > 80 && results.sun[0] > results.ambient[0] + 40);
assert(results.point[0] > 150 && results.point[1] < 5);
const recipe = structuredClone(fixture.recipe);
const bytes = Buffer.from(
  exportModelGlb(JSON.stringify(recipe), {
    images: new Map([
      [
        "fixture:atlas",
        {
          mimeType: "image/png",
          bytes: modelPng(
            16,
            255,
            16,
            [255, 0, 0],
            (x) => (x < 8 ? [255, 0, 0] : [0, 255, 0]),
            (x) => (x < 8 ? 255 : 0),
          ),
        },
      ],
    ]),
    inspectorExecutable: resolve("target/debug/ai-game-player.exe"),
  }).bytes,
);
writeFileSync(join(root, "assets/alpha-edge.glb"), bytes);
const edge = state();
edge.tick = 32;
Object.assign(edge.payload.drawables[0].burst, {
  atlasColumns: 2,
  atlasRows: 1,
  atlasFrames: 2,
  frameBlend: true,
});
Object.assign(edge.payload.drawables[0].asset, {
  projectPath: "assets/alpha-edge.glb",
  sourceHash: createHash("sha256").update(bytes).digest("hex"),
});
render("edge-blend", edge);
const reference = structuredClone(edge);
reference.tick = 2;
Object.assign(reference.payload.drawables[0].burst, {
  frameBlend: false,
  alphaCurve: { x: 0.5, y: 0.5, z: 0.5 },
});
render("edge-reference", reference);
assert(
  results["edge-blend"].every(
    (c, i) => Math.abs(c - results["edge-reference"][i]) <= 1,
  ),
  "Transparent neighbor RGB must not leak or darken the red frame",
);
writeFileSync(
  join(output, "result.json"),
  JSON.stringify(
    {
      status: "passed",
      results,
      cases: [
        "adjacent cells",
        "black without lights",
        "ambient",
        "directional",
        "point",
        "alpha-correct transparent neighbor",
      ],
      scope:
        "Actual GPU 128x128, scene sprite illumination is approximate diffuse",
    },
    null,
    2,
  ),
);
console.log(output);
