import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRuntimeFixture } from "./runtime-fixture.ts";
import { prepareNativePlayerPackage } from "../../studio/workspace/player-build-service.ts";

/** Separate delivery variant: same 512 objects, 4 components and 16 systems,
 * with one visible input indicator and one camera, through ordinary builtins. */
export function createRuntimeWindowFixture(
  parent: string,
  indicatorWriteOnChange = false,
) {
  const fixture = createRuntimeFixture(parent, "neutral-window");
  const scenePath = join(fixture.root, "scenes/main.game.json");
  const scene = JSON.parse(readFileSync(scenePath, "utf8"));
  scene.objects[0].components[1] = {
    id: "instance:transform",
    type: "core:transform2d",
    enabled: true,
    data: { position: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } },
  };
  scene.objects[0].components[2] = {
    id: "instance:shape",
    type: "render:shape2d",
    enabled: true,
    data: {
      shape: "rectangle",
      size: { x: 2, y: 2 },
      color: "#e7b85d",
      layer: 1,
    },
  };
  scene.objects[511].components[1] = {
    id: "instance:camera",
    type: "render:camera2d",
    enabled: true,
    data: { zoom: 1, primary: true, clearColor: "#101820" },
  };
  writeFileSync(scenePath, JSON.stringify(scene) + "\n");
  const manifestPath = join(fixture.root, "scripts/runtime.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.builtin_components = [
    "core:transform2d",
    "render:shape2d",
    "render:camera2d",
  ];
  manifest.systems[0].writable.push({
    object: scene.objects[0].id,
    component: "instance:shape",
  });
  writeFileSync(manifestPath, JSON.stringify(manifest) + "\n");
  const sourcePath = join(fixture.root, "scripts/group-0.ts");
  const source = readFileSync(sourcePath, "utf8");
  writeFileSync(
    sourcePath,
    source.replace(
      "onFixedUpdate(ctx) {",
      indicatorWriteOnChange
        ? "onFixedUpdate(ctx) {\n    const color = ctx.readInput('fixture:action') ? '#23a1e7' : '#e7b85d'; if (ctx.readField('fixture:object-000','instance:shape','/color') !== color) ctx.writeField('fixture:object-000','instance:shape','/color',color);"
        : "onFixedUpdate(ctx) {\n    ctx.writeField('fixture:object-000','instance:shape','/color',ctx.readInput('fixture:action') ? '#23a1e7' : '#e7b85d');",
    ),
  );
  writeFileSync(
    join(fixture.root, "input/actions.json"),
    JSON.stringify({
      schemaVersion: "1.0.0",
      actions: [{ id: "fixture:action", bindings: ["KeyD"] }],
    }),
  );
  const project = JSON.parse(
    readFileSync(join(fixture.root, "project.aigame.json"), "utf8"),
  );
  const prepared = prepareNativePlayerPackage(
    fixture.root,
    { id: project.id, name: "Neutral R11 window", version: "1" },
    "scenes/main.game.json",
    "0.4.0-preview.1",
  );
  const packagePath = join(parent, "window-package.json");
  writeFileSync(packagePath, JSON.stringify(prepared.payload) + "\n");
  return {
    ...fixture,
    indicatorWriteOnChange,
    packagePath,
    files: [
      ...fixture.files,
      join(fixture.root, "input/actions.json"),
      packagePath,
    ],
  };
}
