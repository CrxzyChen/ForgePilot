import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildSync } from "esbuild";
import { createMixedShapeProject } from "./mixed-shape-project-fixture.ts";
import { NativeProjectSession } from "../../studio/workspace/project-session-service.ts";
import { prepareNativePlayerPackage } from "../../studio/workspace/player-build-service.ts";
import { nativeRuntimeEvidenceSources } from "../r10/native-runtime-sources.ts";
import { runEngineGate } from "./evidence.ts";

mkdirSync("artifacts/engine-functional/r15-shape-admission-before", {
  recursive: true,
});
const output = mkdtempSync(
  resolve("artifacts/engine-functional/r15-shape-admission-before/run-"),
);
const files: string[] = [];
const deps = buildSync({
  entryPoints: [
    "studio/workspace/project-session-service.ts",
    "studio/workspace/player-build-service.ts",
    "scripts/engine/mixed-shape-project-fixture.ts",
  ],
  bundle: true,
  platform: "node",
  packages: "external",
  write: false,
  outdir: "unused-shape-admission-before",
  metafile: true,
  logLevel: "silent",
});
await runEngineGate(
  "R15",
  "r15-render-animation/1",
  "shape-admission-before",
  "BASELINE",
  [
    {
      id: "fresh-selected-unknown-source-and-SDK-shapes-admitted-as-rectangles-before",
      async run() {
        const fixture = createMixedShapeProject(output);
        const shape = fixture.scene.objects
          .find((o) => o.id === "fixture:sprite-0")!
          .components.find((c) => c.type === "render:shape2d")!;
        shape.data.shape = "circle";
        fixture.put(fixture.manifest.scene, fixture.scene);
        fixture.put(
          "scripts/light.ts",
          `import{defineSystem}from'@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){if(ctx.tick===0)ctx.writeField('fixture:sprite-0','instance:shape2d','/shape','capsule');}});`,
        );
        files.push(...fixture.files);
        const pkg = prepareNativePlayerPackage(
          fixture.root,
          {
            id: "fixture:r15-shape-admission",
            name: "Shape admission",
            version: "1",
          },
          fixture.manifest.scene,
          "0.4.0-preview.1",
        ).payload;
        const packagePath = join(output, "player.json");
        writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + "\n");
        files.push(packagePath);
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve("target/debug/game-runtime.exe"),
          { render: true },
        );
        let snapshot: unknown;
        try {
          assert.equal((await session.advance([[]])).failure, null);
          const saved = await session.checkpoint();
          assert.match(JSON.stringify(saved), /capsule/u);
          const checkpointPath = join(output, "actual-sdk-checkpoint.json");
          writeFileSync(checkpointPath, JSON.stringify(saved, null, 2) + "\n");
          files.push(checkpointPath);
          snapshot = session.renderSnapshot(1, 1)!;
          assert(snapshot);
        } finally {
          await session.close();
        }
        const observe = join(output, "actual-player-observe.json"),
          request = join(output, "request.json");
        writeFileSync(request, JSON.stringify({ ticks: 1, inputs: [] }));
        files.push(request);
        const run = spawnSync(
          resolve("target/debug/ai-game-player.exe"),
          [
            "--package",
            packagePath,
            "--observe-runtime",
            observe,
            "--request",
            request,
          ],
          {
            windowsHide: true,
            encoding: "utf8",
            timeout: 60000,
            maxBuffer: 8 * 1024 * 1024,
          },
        );
        const processPath = join(output, "actual-player-process.json");
        writeFileSync(
          processPath,
          JSON.stringify(
            {
              status: run.status,
              error: run.error?.message,
              stdout: run.stdout,
              stderr: run.stderr,
            },
            null,
            2,
          ) + "\n",
        );
        files.push(processPath);
        assert(!run.error);
        assert.equal(run.status, 0, run.stdout + run.stderr);
        const actual = JSON.parse(readFileSync(observe, "utf8"));
        files.push(observe);
        assert.equal(actual.status, "completed");
        assert.deepEqual(
          actual.renderSnapshot.payload,
          (snapshot as { payload: unknown }).payload,
        );
        assert.equal(
          actual.renderSnapshot.payload.drawables.filter(
            (d: { primitive: string }) => d.primitive === "shape2d",
          ).length,
          64,
        );
        return {
          sourceShape: "circle",
          sdkWrittenShape: "capsule",
          compiler: "ADMITTED_UNSUPPORTED_VALUE_BEFORE",
          actualSdkTicks: 1,
          independentPlayerProcesses: 1,
          projection: "SHAPE_VALUE_DISCARDED_RECTANGLE_DTO_BEFORE",
          actualGpuCapture: "NOT_RUN",
          formalAcceptance: "NOT_THIS_BASELINE",
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    "scripts/engine/check-r15-shape-admission-baseline.ts",
    "target/debug/game-runtime.exe",
    "target/debug/ai-game-player.exe",
  ],
  () => files,
);
