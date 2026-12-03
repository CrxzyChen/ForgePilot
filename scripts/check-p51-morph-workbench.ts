import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import electron from "electron";
const fixture = JSON.parse(readFileSync(process.argv[2], "utf8"));
const lod = process.argv.includes('--lod');
const evidence = mkdtempSync(resolve(lod ? 'artifacts/p52-lod-workbench-' : "artifacts/p51-morph-workbench-"));
const app = join(evidence, "app"),
  project = join(evidence, "project");
mkdirSync(app);
cpSync(fixture.root, project, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === ".aigame" || s === ".git"),
});
const scene = JSON.parse(
  readFileSync(join(project, "scenes/main.game.json"), "utf8"),
);
if (fixture.expression || lod) {
  scene.objects.push({
    id: "object:expression-camera",
    name: "Expression camera",
    enabled: true,
    visible: true,
    locked: false,
    parentId: null,
    order: scene.objects.length,
    components: [
      {
        id: "component:expression-camera-transform",
        type: "core:transform3d",
        enabled: true,
        data: {
          position: lod ? {x:1,y:1,z:5} : { x: 0, y: -0.12, z: 3.2 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
      },
      {
        id: "component:expression-camera",
        type: "render:camera3d",
        enabled: true,
        data: {
          primary: true,
          fieldOfView: 60,
          near: 0.01,
          far: 100,
          clearColor: "#080c11",
        },
      },
    ],
  });
  writeFileSync(
    join(project, "scenes/main.game.json"),
    JSON.stringify(scene, null, 2),
  );
}
if (process.argv.includes("--retarget")) {
  scene.objects = scene.objects.slice(0, 1);
  writeFileSync(
    join(project, "scenes/main.game.json"),
    JSON.stringify(scene, null, 2),
  );
}
const manifestPath = join(project, "project.aigame.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
manifest.capabilities = [
  ...new Set([
    ...manifest.capabilities,
    "3d",
    "perspective-camera",
    "primitive-mesh",
  ]),
];
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
const mesh = scene.objects[0].components.find(
  (c: { type: string }) => c.type === "render:mesh3d",
).data;
if(lod) {
  const sourcePath=join(project,mesh.animation.sourcePath);
  const source=JSON.parse(readFileSync(sourcePath,'utf8'));
  const track=source.clips[0].tracks.find((t:{id:string})=>t.id==='track:move');
  track.keys.splice(1,0,{id:'key:redundant-middle',tick:30,value:[1,0,0]});
  writeFileSync(sourcePath,JSON.stringify(source));
}
// Use the front head silhouette, not the first blink delta (an eye pole).
const expressionVertex = fixture.expression
  ? JSON.parse(
      readFileSync(
        join(
          project,
          `models/animation-${createHash("sha256").update(mesh.mesh).digest("hex")}.model.json`,
        ),
        "utf8",
      ),
    ).parts[0].geometry.mesh.vertices[0].id
  : undefined;
for (const name of ["templates", "assets", "bin", "target"])
  symlinkSync(resolve(name), join(app, name), "junction");
mkdirSync(join(app, "artifacts"));
writeFileSync(join(app, "package.json"), readFileSync("package.json"));
const run = async (
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  name: string,
) => {
  const start = Date.now();
  console.log("Morph Workbench: " + name + " starting");
  const child = spawn(executable, args, {
    windowsHide: true,
    timeout: 90000,
    env,
  });
  let log = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (chunk) => {
      log += chunk.toString();
      if (name === "workbench") process.stdout.write(chunk);
    });
  const code = await new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  writeFileSync(join(evidence, name + ".log"), log);
  assert.equal(code, 0, log + "\n" + evidence);
  console.log(
    "Morph Workbench: " + name + " passed in " + (Date.now() - start) + " ms",
  );
};
await run(
  process.execPath,
  ["scripts/build-electron.mjs"],
  { ...process.env, AIGAME_STUDIO_BUILD_OUTPUT: join(app, "dist/electron") },
  "isolated-build",
);
await run(
  electron as unknown as string,
  [join(app, "dist/electron/main/main.js")],
  {
    ...process.env,
    AIGAME_STUDIO_USER_DATA: join(evidence, "user-data"),
    AIGAME_STUDIO_P36_GATE_PROJECT: project,
    AIGAME_STUDIO_P51_MORPH_ONLY: lod ? '0' : "1",
    AIGAME_STUDIO_P52_LOD_ONLY: lod ? '1' : '0',
    AIGAME_STUDIO_MORPH_RETARGET: process.argv.includes("--retarget")
      ? "1"
      : "0",
    AIGAME_STUDIO_MORPH_SOURCE: mesh.animation.sourcePath,
    AIGAME_STUDIO_MORPH_RESOURCE: mesh.morph?.morphPath ?? '',
    AIGAME_STUDIO_MORPH_EXPRESSION: fixture.expression ? "1" : "0",
    ...(expressionVertex
      ? { AIGAME_STUDIO_MORPH_VERTEX: expressionVertex }
      : {}),
  },
  "workbench",
);
console.log(
  "PASS actual morph Workbench edit, scene refresh, undo and reopen: " +
    evidence,
);
