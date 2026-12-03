import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { prepareNativeProjectDefinition } from "../../studio/compiler/native-project-loader.ts";
const source = resolve(process.argv[2]!);
const baseline = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
const fixture = JSON.parse(readFileSync(join(source, "fixture.json"), "utf8"));
const output = mkdtempSync(resolve("artifacts/burst3d-admission-"));
const request = join(output, "request.json");
writeFileSync(request, JSON.stringify({ ticks: 1, inputs: [] }));
const results = [];
for (const name of [
  "descriptor",
  "fractional-count",
  "extra-field",
  "budget",
  "legacy-version",
  "atlas-range",
  "v2-version",
  "delay-budget",
  "zero-direction",
  "directional-rotation",
  "mesh-blend",
  "v3-version",
  "detached-world",
  "overlap-budget",
  "attached-overlap",
  "detached-light",
]) {
  const pkg = structuredClone(baseline),
    program = pkg.runtime.native.program;
  const component = program.components.find(
    ([, v]: [unknown, { component_type: string }]) =>
      v.component_type === "render:burst3d",
  );
  if (name === "descriptor")
    program.registry.components.find(
      (d: { type: string }) => d.type === "render:burst3d",
    ).fields[3].constraints.maximum = 1000;
  if (name === "fractional-count") component[1].value.count = 1.5;
  if (name === "extra-field") component[1].value.rendererHandle = 42;
  if (name === "budget") component[1].value.count = 17;
  if (name === "legacy-version")
    component[1].value.version = "native-burst3d/1";
  if (name === "atlas-range") component[1].value.atlasFrames = 5;
  if (name === "v2-version") component[1].value.version = "native-burst3d/2";
  if (name === "v3-version") component[1].value.version = "native-burst3d/3";
  if (name === "detached-world") Object.assign(component[1].value,{detachOnTrigger:true,worldSpace:true});
  if (name === "overlap-budget") Object.assign(component[1].value,{detachOnTrigger:true,maxBursts:16});
  if (name === "attached-overlap") Object.assign(component[1].value,{detachOnTrigger:false,maxBursts:2});
  if (name === "detached-light") Object.assign(component[1].value,{detachOnTrigger:true,maxBursts:1});
  if (name === "delay-budget") component[1].value.delayTicks = 61;
  if (name === "zero-direction")
    component[1].value.direction = { x: 0, y: 0, z: 0 };
  if (name === "directional-rotation")
    Object.assign(component[1].value, { facing: "directional", rotation: 1 });
  if (name === "mesh-blend")
    Object.assign(component[1].value, {
      surface: "mesh",
      facing: "mesh",
      atlasColumns: 1,
      atlasRows: 1,
      atlasFrames: 1,
      frameBlend: true,
    });
  pkg.scene.objects
    .find((o: { id: string }) => o.id === "fixture:mesh")
    .components.find(
      (c: { type: string }) => c.type === "render:burst3d",
    ).data = structuredClone(component[1].value);
  const path = join(output, name + ".json");
  writeFileSync(path, JSON.stringify(pkg));
  const observation = join(output, name + "-result.json");
  const run = spawnSync(
    resolve("target/debug/ai-game-player.exe"),
    ["--package", path, "--observe-runtime", observation, "--request", request],
    { encoding: "utf8", windowsHide: true, timeout: 30000 },
  );
  const result = existsSync(observation)
    ? JSON.parse(readFileSync(observation, "utf8"))
    : { status: "admission-rejected", stdout: run.stdout, stderr: run.stderr };
  if (!existsSync(observation)) assert.notEqual(run.status, 0, name);
  const details = JSON.stringify(result);
  assert.notEqual(result.status, "completed", name);
  assert.match(details, /NATIVE_BURST3D|SDK_SCHEMA_INVALID/, name);
  results.push({
    name,
    status: result.status,
    exit: run.status,
    details: result,
  });
}
const scenePath = join(fixture.root, "scenes/main.game.json"),
  original = readFileSync(scenePath, "utf8");
try {
  const scene = JSON.parse(original);
  scene.objects
    .find((o: { id: string }) => o.id === "fixture:mesh")
    .components.find(
      (c: { type: string }) => c.type === "render:burst3d",
    ).data.count = 1.5;
  writeFileSync(scenePath, JSON.stringify(scene));
  assert.throws(
    () => prepareNativeProjectDefinition(fixture.root),
    /NATIVE_BURST3D|bounded native-burst/,
  );
} finally {
  writeFileSync(scenePath, original);
}
writeFileSync(
  join(output, "result.json"),
  JSON.stringify(
    { status: "passed", results, compilerRejectsFractionalCount: true },
    null,
    2,
  ),
);
console.log(output);
