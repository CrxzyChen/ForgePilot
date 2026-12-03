import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { hashFile, runEngineGate } from "./evidence.ts";
import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";

type Receipt = {
  status: string;
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
  cases: Array<{ id: string; details: { package?: string } }>;
};
const [deliveryPath, loopbackPath] = process.argv.slice(2);
assert(
  deliveryPath && loopbackPath,
  "Pass current public delivery and Player loopback receipts",
);
const receipts = [deliveryPath, loopbackPath].map(
  (p) => JSON.parse(readFileSync(p, "utf8")) as Receipt,
);
for (const r of receipts) {
  assert.equal(r.status, "PASS");
  for (const [path, hash] of Object.entries({
    ...r.hashes,
    ...r.artifactHashes,
  }))
    assert.equal(hashFile(path), hash, path);
}
const rust = verifiedRustRegression();
const observer = Object.keys(receipts[1]!.artifactHashes).find((p) =>
  p.endsWith("wasapi-loopback-observer.exe"),
)!;
assert(observer);
const source = dirname(
  receipts[0]!.cases.find(
    (c) => c.id === "ordinary-project10-mixed-sdk-player15",
  )!.details.package!,
);
const base = resolve(
  "artifacts/engine-functional/r16-ordinary-studio-audio2-window",
);
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, "run-")),
  root = join(out, "project"),
  appRoot = join(out, "app"),
  buildRoot = join(appRoot, "dist/electron");
mkdirSync(appRoot);
cpSync(source, root, { recursive: true });
for (const name of ["target", "templates", "schemas", "third-party", "assets"])
  symlinkSync(resolve(name), join(appRoot, name), "junction");
const config = join(out, "config.json");
writeFileSync(
  config,
  JSON.stringify({ out, root, appRoot, observer }, null, 2),
);
const files = [config];
const all = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name));
const electron = createRequire(import.meta.url)("electron") as string;
const probe = "scripts/engine/r16-studio-audio-window-probe.mjs";
const inputs = [
  process.argv[1]!,
  probe,
  deliveryPath,
  loopbackPath,
  observer,
  electron,
  "docs/testing/R16-ORDINARY-STUDIO-AUDIO2-WINDOW.json",
  "docs/testing/R16-ORDINARY-AUDIO2-LOOPBACK.json",
  "scripts/build-electron.mjs",
  "scripts/mikktspace-bundle-plugin.mjs",
  "scripts/copy-installed-authoring-fixtures.mjs",
  "scripts/engine/evidence.ts",
  "package-lock.json",
  rust.report,
  ...Object.keys(rust.binaries),
  "target/debug/ui-runtime-v2.exe",
  ...all("studio"),
  ...all("schemas"),
  ...all("templates"),
  ...all(root).filter(
    (p) => !p.replaceAll("\\", "/").includes(".aigame/local"),
  ),
];
async function run(
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  name: string,
  timeout: number,
) {
  const child = spawn(executable, args, {
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "",
    stderr = "";
  child.stdout.on("data", (data) => {
    stdout += data;
  });
  child.stderr.on("data", (data) => {
    stderr += data;
  });
  const timer = setTimeout(() => child.kill(), timeout);
  const exit = await new Promise<number | null>((yes, no) => {
    child.once("close", yes);
    child.once("error", no);
  }).finally(() => clearTimeout(timer));
  const path = join(out, name + ".json");
  writeFileSync(
    path,
    JSON.stringify({ executable, args, exit, stdout, stderr }, null, 2),
  );
  files.push(path);
  return { exit, stdout, stderr };
}
await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  "ordinary-studio-audio2-window",
  "ACTUAL_PRODUCT_WORKBENCH_AUDIO2_AND_ENDPOINT_LOOPBACK_NOT_FULL_QUALIFICATION",
  [
    {
      id: "ordinary-Workbench-source-Worker-SDK-hook-device-and-family-journey",
      async run() {
        const built = await run(
          process.execPath,
          ["scripts/build-electron.mjs"],
          { ...process.env, AIGAME_STUDIO_BUILD_OUTPUT: buildRoot },
          "build",
          300000,
        );
        assert.equal(built.exit, 0, built.stderr);
        files.push(...all(buildRoot));
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        for (const key of Object.keys(env))
          if (key.startsWith("AIGAME_STUDIO_") && key.includes("GATE"))
            delete env[key];
        const ran = await run(
          electron,
          [resolve(probe), config],
          env,
          "process",
          180000,
        );
        files.push(
          ...readdirSync(out, { withFileTypes: true })
            .filter((f) => f.isFile())
            .map((f) => join(out, f.name)),
        );
        if (existsSync(join(out, "loopback")))
          files.push(...all(join(out, "loopback")));
        assert(
          existsSync(join(out, "workbench-result.json")),
          JSON.stringify(ran),
        );
        const result = JSON.parse(
          readFileSync(join(out, "workbench-result.json"), "utf8"),
        );
        assert.equal(ran.exit, 0, JSON.stringify(result));
        assert.equal(result.status, "PASS");
        assert.equal(result.cases.length, 5);
        assert(
          result.cases.every((c: { status: string }) => c.status === "PASS"),
        );
        assert.deepEqual(result.errors, []);
        assert.equal(
          result.consoleErrors.filter((e: { level: number }) => e.level >= 3)
            .length,
          0,
        );
        return {
          result: join(out, "workbench-result.json"),
          cases: result.cases,
          physicalUnplug: false,
          fullWorkbench: true,
        };
      },
    },
    {
      id: "ordinary-Studio-actual-endpoint-tone-pause-recovery-scenes-stop",
      run() {
        const ready = JSON.parse(
          readFileSync(join(out, "observer-ready.json"), "utf8"),
        ) as {
          sampleRate: number;
          channels: number;
          endpoint: string;
          format: string;
        };
        const result = JSON.parse(
          readFileSync(join(out, "workbench-result.json"), "utf8"),
        ) as {
          status: string;
          stages: Array<{
            name: string;
            audible: boolean;
            capture: {
              samples: number;
              callbacks: unknown[];
              errors: unknown[];
              overrun: boolean;
            };
          }>;
        };
        assert.equal(result.status, "PASS");
        assert.equal(ready.format, "f32le");
        assert.deepEqual(
          result.stages.map((s) => s.name),
          [
            "initial",
            "playing",
            "paused",
            "resumed",
            "device-unavailable",
            "recovered",
            "scene-ui",
            "scene-audio",
            "scene-mixed",
            "stopped",
            "reopened",
            "final-stop",
          ],
        );
        const bands = result.stages.map((s) => {
          assert.deepEqual(s.capture.errors, []);
          assert.equal(s.capture.overrun, false);
          assert(s.capture.callbacks.length > 0);
          const bytes = readFileSync(join(out, "loopback", s.name + ".f32le"));
          const samples = new Float32Array(
            bytes.buffer.slice(
              bytes.byteOffset,
              bytes.byteOffset + bytes.byteLength,
            ),
          );
          assert.equal(samples.length, s.capture.samples);
          assert(samples.every(Number.isFinite));
          const frames = samples.length / ready.channels;
          assert(Number.isInteger(frames) && frames >= ready.sampleRate * 0.35);
          const amplitudes = [440, 660, 880, 1100].map((hz) => {
            let real = 0,
              imag = 0;
            for (let n = 0; n < frames; n++) {
              const phase = (2 * Math.PI * hz * n) / ready.sampleRate,
                value = samples[n * ready.channels]!;
              real += value * Math.cos(phase);
              imag += value * Math.sin(phase);
            }
            return (2 * Math.hypot(real, imag)) / frames;
          });
          return { name: s.name, audible: s.audible, frames, amplitudes };
        });
        const path = join(out, "signal-analysis.json");
        writeFileSync(
          path,
          JSON.stringify(
            {
              ready,
              bands,
              scope: "OS_ENDPOINT_MIX_NOT_ACOUSTIC_OR_FULL_QUALIFICATION",
            },
            null,
            2,
          ),
        );
        files.push(path);
        const playing = bands.find((s) => s.name === "playing")!.amplitudes;
        for (const stage of bands)
          for (const [i, value] of stage.amplitudes.entries()) {
            if (stage.audible) {
              assert(value > 0.0001, stage.name);
              assert(
                value / playing[i]! >= 0.85 && value / playing[i]! <= 1.15,
                stage.name + " gain",
              );
            } else {
              assert(
                value < 0.0001 && value < playing[i]! * 0.05,
                stage.name + " silence",
              );
            }
          }
        return { analysis: path, endpoint: ready, stages: bands.length };
      },
    },
  ],
  [...new Set(inputs)],
  () => [...new Set(files)],
);
