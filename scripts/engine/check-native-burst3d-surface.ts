import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { readRgbaCapture } from "../fixtures/read-rgba-capture.ts";
const source = resolve(process.argv[2]!),
  root = JSON.parse(readFileSync(join(source, "fixture.json"), "utf8")).root;
const output = mkdtempSync(resolve("artifacts/burst3d-surface-"));
const template = JSON.parse(
  readFileSync(join(source, "snapshot-2.json"), "utf8"),
);
const results: Record<string, number[]> = {};
for (const mode of ["alpha", "additive", "billboard", "axial"]) {
  const snapshot = structuredClone(template),
    draw = snapshot.payload.drawables[0];
  snapshot.payload.cameras[0].clearColor = [0.15, 0.15, 0.15, 1];
  draw.burst.count = 1;
  draw.burst.surface = mode === "additive" ? "additive" : "alpha";
  if (mode === "billboard" || mode === "axial") {
    draw.burst.facing = mode;
    // Edge-on authored rotation must not hide a camera-facing surface.
    draw.worldMatrix = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1];
  }
  const input = join(output, mode + ".json"),
    image = join(output, mode + ".png");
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
  results[mode] = Array.from(
    pixels.subarray((64 * 128 + 64) * 4, (64 * 128 + 64) * 4 + 4),
  );
}
assert(
  results.additive![2]! > results.alpha![2]! + 20,
  "Additive must preserve destination blue; alpha attenuates it",
);
assert(
  results.billboard![0]! > results.billboard![2]! + 50,
  "Billboard remains visible despite authored edge-on rotation",
);
assert.deepEqual(
  results.billboard,
  results.axial,
  "Axial and spherical agree for level camera",
);
writeFileSync(
  join(output, "result.json"),
  JSON.stringify(
    {
      status: "passed",
      results,
      scope: "Actual GPU alpha/additive pixels and camera-facing modes",
    },
    null,
    2,
  ),
);
console.log(output);
