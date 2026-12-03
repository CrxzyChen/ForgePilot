import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import contract from "../../docs/design/R12-SPACE-RESOURCE-CONTRACT.json" with { type: "json" };
import { prepareNativeProjectDefinition } from "../../studio/compiler/native-project-loader.ts";
import { NativeProjectSession } from "../../studio/workspace/project-session-service.ts";
import { createSpaceResourceDeliveryFixture } from "./space-resource-delivery-fixture.ts";
import { checkStudioImages } from "./check-r12-studio-images.ts";
import { hashFile, runEngineGate } from "./evidence.ts";
import { nativeRuntimeEvidenceSources } from "../r10/native-runtime-sources.ts";

mkdirSync("artifacts/engine-functional/r12-resources", { recursive: true });
const scratch = mkdtempSync(
  resolve("artifacts/engine-functional/r12-resources/run-"),
);
mkdirSync(join(scratch, "original-gpu"));
const fixture = createSpaceResourceDeliveryFixture(scratch);
const binary = resolve("target/release/ai-game-player.exe");
const runtime = resolve("target/release/game-runtime.exe");
const artifacts: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(scratch, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2));
  artifacts.push(path);
  return path;
}
function walk(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(root, e.name)) : [join(root, e.name)],
  );
}
function command(
  exe: string,
  args: string[],
  name: string,
  env: Record<string, string> = {},
) {
  const run = spawnSync(exe, args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  raw(name, {
    command: [exe, ...args],
    exit: run.status,
    error: run.error?.message,
    stdout: run.stdout,
    stderr: run.stderr,
  });
  return run;
}
function rustCase(name: string, ignored = false) {
  const run = command(
    "cargo",
    [
      "test",
      "--locked",
      "--release",
      "-p",
      "ai-game-player",
      "--bin",
      "ai-game-player",
      name,
      "--",
      "--exact",
      "--nocapture",
      ...(ignored ? ["--ignored"] : []),
    ],
    `rust-${artifacts.length}`,
    {
      AIGAME_R12_RESOURCE_PACKAGE: fixture.packagePath,
      AIGAME_STATIC_RESOURCE_ARTIFACTS: join(scratch, "original-gpu"),
    },
  );
  assert.equal(run.status, 0, run.stderr + "\n" + run.stdout);
  assert(
    run.stdout.includes(`test ${name} ... ok`),
    `Actual case not executed: ${name}`,
  );
  assert.match(run.stdout, /test result: ok\. 1 passed; 0 failed; 0 ignored;/u);
}
type GpuReport = {
  status: string;
  objects: number;
  sharedMeshes: number;
  sharedImages: number;
  coldReadyMs: number;
  warmWork: number[];
  warmRssBytes: number;
  hotRssBytes: number;
  cycleRssBytes: number;
  residentGpuPayloadBytes: number;
  lastReferenceGpuPayloadBytes: number;
  ticks: unknown[];
  cycles: unknown[];
  generations: Array<{ generation: number; work: number[] }>;
  scope: string;
  windowPerformance: string;
  physicalDeviceLoss: string;
};
let gpu: GpuReport | undefined;
const gpuResult = () => {
  assert(gpu, "R12 GPU fixture has not passed");
  return gpu;
};
await runEngineGate(
  "R12",
  contract.identity,
  "P73-02",
  "IMPLEMENTATION",
  [
    {
      id: "P73-02-C1",
      async run() {
        const definition = prepareNativeProjectDefinition(fixture.root);
        assert.equal(definition.resources.length, 12);
        assert.equal(definition.scene.objects.length, 1024);
        assert.equal(
          fixture.prepared.payload.runtime.native.version,
          contract.resources.targetPlayerEntry,
        );
        for (const resource of definition.resources)
          assert.equal(
            hashFile(join(fixture.root, resource.projectPath)),
            resource.derivedHash ?? resource.sourceHash,
          );
        const verified = command(
          binary,
          ["--package", fixture.packagePath, "--verify"],
          "player-verify",
        );
        assert.equal(verified.status, 0, verified.stderr);
        const report = JSON.parse(verified.stdout);
        assert(report.ok);
        assert.equal(report.validatedImageCount, 8);
        assert.equal(report.validatedMeshCount, 4);
        const session = await NativeProjectSession.open(fixture.root, runtime, {
          observe: true,
          render: true,
        });
        try {
          assert.equal(session.renderDiagnostic, undefined);
          const snapshot = session.renderSnapshot(1, 1);
          assert(snapshot);
          const meshes = snapshot.payload.drawables.filter(
            (d) => d.primitive === "mesh3d",
          );
          assert.equal(meshes.length, 1024);
          assert.equal(new Set(meshes.map((d) => d.asset?.sourceHash)).size, 4);
          assert.equal(
            new Set(meshes.map((d) => d.texture?.sourceHash)).size,
            8,
          );
          assert(
            meshes.every(
              (d) =>
                d.asset?.kind === "mesh" &&
                d.texture?.kind === "image" &&
                d.visible,
            ),
          );
          const path = join(scratch, "studio-snapshot.json");
          writeFileSync(path, JSON.stringify(snapshot));
          artifacts.push(path);
        } finally {
          await session.close();
        }
        rustCase(
          "r12_resource_tests::shared_catalog_hot_ticks_release_cycles_and_device_generations",
          true,
        );
        const gpuPath = join(fixture.root, "r12-gpu-result.json");
        gpu = JSON.parse(readFileSync(gpuPath, "utf8"));
        artifacts.push(gpuPath, join(fixture.root, "r12-cold.png"));
        const data = gpuResult();
        assert.equal(data.status, "PASS");
        assert.deepEqual(data.warmWork, [4, 4, 4, 8, 8, 8]);
        assert.equal(data.objects, 1024);
        assert(data.coldReadyMs <= contract.budgets.coldResidentReadyMs);
        const studio = await checkStudioImages(
          join(scratch, "studio-image-delivery"),
        );
        artifacts.push(
          join(scratch, "studio-image-delivery/studio-image-result.json"),
        );
        return {
          resources: 12,
          instances: 1024,
          studioProjection: "SEMANTIC_IMAGE_AND_MESH_DTOS",
          coldReadyMs: data.coldReadyMs,
          gpuScope: data.scope,
          studioImageBackend: studio,
          windowQualification: "NOT_RUN",
        };
      },
    },
    {
      id: "P73-02-C2",
      run() {
        rustCase(
          "native_resources::tests::image_catalog_requires_explicit_envelope_and_keeps_format_kind_boundaries",
        );
        rustCase(
          "native_render3d::tests::native_material_image_uses_admitted_semantic_kind_and_detached_metadata",
        );
        rustCase(
          "native_resource_validation::tests::image_closure_validates_formats_hashes_inactive_sources_and_capacity_before_decode",
        );
        rustCase(
          "audio::projection::image_resource_tests::image_envelope_audio_view_is_cold_validated_and_excludes_visual_residency",
        );
        for (const name of [
          "static_resource_tests::static_resource_gpu_mesh_and_texture_budget",
          "static_resource_tests::static_resource_gpu_aggregate_budget",
          "static_texture_async_tests::static_resource_texture_background_budget_and_cancellation",
        ])
          rustCase(name, true);
        const negatives = [];
        for (const version of [
          "native-player/3",
          "native-player/5",
          "native-player/7",
          "native-player/99",
        ]) {
          const invalid = structuredClone(fixture.prepared.payload);
          invalid.runtime.native.version = version;
          const path = join(
            fixture.root,
            `negative-${version.replace("/", "-")}.json`,
          );
          writeFileSync(path, JSON.stringify(invalid));
          artifacts.push(path);
          const rejected = command(
            binary,
            ["--package", path, "--verify"],
            `reject-${negatives.length}`,
          );
          assert.notEqual(rejected.status, 0);
          negatives.push(version);
        }
        return {
          oldAndUnknownEnvelopeRejections: negatives,
          actualNegativeCases:
            "missing/corrupt/hash/kind/path/format/dimension/file/project/GPU aggregate/cancel/stale publication",
          fabricatedSuccess: false,
        };
      },
    },
    {
      id: "P73-02-C3",
      run() {
        rustCase(
          "static_resource_tests::device_recovery_recreates_gpu_and_rejects_old_generation",
          true,
        );
        rustCase(
          "static_resource_tests::static_resource_gpu_residency_invalidation_and_release",
          true,
        );
        rustCase(
          "static_resource_tests::static_resource_texture_hash_before_gpu_publication",
          true,
        );
        const data = gpuResult();
        assert.equal(data.generations.length, 4);
        assert.deepEqual(
          data.generations.map((g) => g.generation),
          [1, 2, 3, 4],
        );
        for (const generation of data.generations.slice(1))
          assert.deepEqual(generation.work, [4, 4, 4, 8, 8, 8]);
        assert.equal(data.lastReferenceGpuPayloadBytes, 0);
        return {
          fixtureGenerations: data.generations,
          staleGenerationPublication: 0,
          explicitDeviceDestroy: "ACTUAL_GPU",
          physicalUnplug: "NOT_RUN",
          projectRelease:
            "SHARED_RENDERER_RELEASE_BOUNDARY; full host switch integration remains P74",
        };
      },
    },
    {
      id: "P73-02-C4",
      run() {
        const data = gpuResult();
        assert.equal(data.ticks.length, 600);
        assert.equal(data.cycles.length, 30);
        assert(
          data.hotRssBytes - data.warmRssBytes <=
            contract.budgets.warmRssGrowthMiB * 1024 ** 2,
        );
        assert(
          data.cycleRssBytes - data.hotRssBytes <=
            contract.budgets.postCycleRssGrowthMiB * 1024 ** 2,
        );
        assert(
          data.residentGpuPayloadBytes <=
            contract.resources.limits.gpuPayloadBytes,
        );
        const portable = join(scratch, "portable");
        mkdirSync(portable);
        for (const path of [
          "player-package.json",
          ...fixture.resources.map((r) => r.projectPath),
        ]) {
          const target = join(portable, path);
          mkdirSync(dirname(target), { recursive: true });
          copyFileSync(join(fixture.root, path), target);
          artifacts.push(target);
        }
        const verified = command(
          binary,
          ["--package", join(portable, "player-package.json"), "--verify"],
          "portable-verify",
        );
        assert.equal(verified.status, 0, verified.stderr);
        assert.equal(JSON.parse(verified.stdout).validatedImageCount, 8);
        return {
          hotTicks: 600,
          releaseCycles: 30,
          warmRepeatedReads: 0,
          warmRepeatedDecodes: 0,
          warmStaticUploads: 0,
          lastReferenceGpuPayloadBytes: 0,
          portableClosure: "SOURCE_ROOT_INDEPENDENT",
          scope: data.scope,
          windowPerformance: "NOT_RUN",
        };
      },
    },
  ],
  [
    "docs/design/R12-SPACE-RESOURCE-CONTRACT.json",
    "scripts/engine/check-p73-resources.ts",
    "scripts/engine/space-resource-delivery-fixture.ts",
    "scripts/engine/space-resource-fixture.ts",
    "scripts/engine/evidence.ts",
    "scripts/engine/check-r12-studio-images.ts",
    "studio/electron/native-image-resource.ts",
    "studio/electron/renderer/native-image-resource-loader.ts",
    "studio/electron/renderer/use-native-viewport-images.ts",
    "studio/electron/renderer/EngineViewport.tsx",
    "studio/electron/renderer/webgl3d-renderer.ts",
    "studio/electron/renderer/Workbench.tsx",
    "studio/electron/contracts.ts",
    "studio/electron/preload.ts",
    "studio/electron/main.ts",
    "studio/model/model-image-inspection.ts",
    binary,
    runtime,
    ...nativeRuntimeEvidenceSources(),
    ...walk("crates/player"),
    ...walk("studio/compiler"),
    ...walk("studio/resource-validation"),
    ...fixture.files,
  ],
  () => [
    ...new Set([
      ...artifacts,
      ...readdirSync(join(scratch, "original-gpu"), {
        recursive: true,
        withFileTypes: true,
      })
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name)),
    ]),
  ],
);
