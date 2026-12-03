import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";
import { hashFile, runEngineGate } from "./evidence.ts";

const receipt = process.argv[2];
assert(receipt, "Pass current public audio2 delivery receipt");
const delivery = JSON.parse(readFileSync(receipt, "utf8")) as {
  status: string;
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
  cases: Array<{ id: string; details: { package?: string } }>;
};
assert.equal(delivery.status, "PASS");
for (const [path, hash] of Object.entries({
  ...delivery.hashes,
  ...delivery.artifactHashes,
}))
  assert.equal(hashFile(path), hash, path);
const rust = verifiedRustRegression();
const loopback = process.argv.includes("--loopback");
const task = loopback ? "ordinary-audio2-loopback" : "ordinary-audio2-process";
const base = resolve("artifacts/engine-functional/r16-" + task);
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, "run-"));
const helper = "scripts/engine/check-r16-ordinary-audio2-process.py";
const packages = delivery.cases
  .filter((c) => c.details.package)
  .map((c) => ({ id: c.id, path: c.details.package! }));
assert.equal(packages.length, 4);
const audio = packages.find(
  (c) => c.id === "ordinary-project10-audio-sdk-player15",
)!;
const runs = [
  ...packages.map((p) => ({ ...p, mode: "close" })),
  { ...audio, id: "ordinary-audio-control-eof", mode: "eof" },
];
const files: string[] = [];
const measurementInputs: string[] = [];
const observer = join(out, "wasapi-loopback-observer.exe");
if (loopback) {
  const source = "scripts/engine/wasapi-loopback-observer.rs";
  const deps = resolve("target/debug/deps");
  const library = (name: string) => {
    const matches = readdirSync(deps)
      .filter((p) => p.startsWith("lib" + name + "-") && p.endsWith(".rlib"))
      .sort();
    assert(matches.length, name);
    return join(deps, matches[0]!);
  };
  const cpal = library("cpal"),
    serde = library("serde_json");
  const nativeLibraries = [
    ...new Set(
      readdirSync("target/debug/build")
        .filter((p) => p.startsWith("windows_x86_64_msvc-"))
        .map((p) => join("target/debug/build", p, "output"))
        .filter(existsSync)
        .flatMap((p) =>
          readFileSync(p, "utf8")
            .split(/\r?\n/)
            .filter((line) =>
              line.startsWith("cargo:rustc-link-search=native="),
            )
            .map((line) =>
              line.slice("cargo:rustc-link-search=native=".length),
            ),
        ),
    ),
  ];
  assert.equal(nativeLibraries.length, 1);
  measurementInputs.push(
    source,
    cpal,
    serde,
    "docs/testing/R16-ORDINARY-AUDIO2-LOOPBACK.json",
    ...nativeLibraries.flatMap((p) =>
      readdirSync(p)
        .filter((f) => f.endsWith(".lib"))
        .map((f) => join(p, f)),
    ),
  );
  const args = [
    "--edition=2024",
    source,
    "-o",
    observer,
    "-L",
    "dependency=" + deps,
    ...nativeLibraries.flatMap((p) => ["-L", "native=" + p]),
    "--extern",
    "cpal=" + cpal,
    "--extern",
    "serde_json=" + serde,
  ];
  const built = spawnSync("rustc", args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 120000,
  });
  const buildReport = join(out, "observer-build.json");
  writeFileSync(
    buildReport,
    JSON.stringify(
      {
        command: ["rustc", ...args],
        status: built.status,
        error: built.error?.message,
        stdout: built.stdout,
        stderr: built.stderr,
        version: spawnSync("rustc", ["-vV"], {
          encoding: "utf8",
          windowsHide: true,
        }).stdout,
      },
      null,
      2,
    ),
  );
  files.push(buildReport);
  assert.equal(built.status, 0, built.stdout + built.stderr);
  measurementInputs.push(observer);
  files.push(observer);
}
await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  task,
  loopback
    ? "ORDINARY_WINDOW_ACTUAL_ENDPOINT_LOOPBACK_NOT_FULL_QUALIFICATION"
    : "ORDINARY_WINDOW_ACTUAL_NATIVE_DEVICE_CONTROL_NOT_LOOPBACK_OR_PERFORMANCE",
  runs.map(({ id, path, mode }) => ({
    id,
    run() {
      const destination = join(out, id);
      mkdirSync(destination);
      const args = [
        helper,
        resolve("target/debug/ai-game-player.exe"),
        path,
        destination,
        mode,
        ...(loopback
          ? [
              observer,
              id === "ordinary-project10-ui-sdk-player15" ? "ui" : "audio",
            ]
          : []),
      ];
      const result = spawnSync("python", args, {
        encoding: "utf8",
        windowsHide: true,
        timeout: 90000,
        maxBuffer: 8 * 1024 * 1024,
      });
      const command = join(destination, "command.json");
      writeFileSync(
        command,
        JSON.stringify(
          {
            command: ["python", ...args],
            status: result.status,
            error: result.error?.message,
            stdout: result.stdout,
            stderr: result.stderr,
          },
          null,
          2,
        ),
      );
      files.push(
        ...readdirSync(destination, { recursive: true, withFileTypes: true })
          .filter((f) => f.isFile())
          .map((f) => join(f.parentPath, f.name)),
      );
      assert(!result.error, result.error?.message);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      const report = JSON.parse(
        readFileSync(join(destination, "result.json"), "utf8"),
      );
      assert.equal(report.status, "PASS");
      assert.equal(report.cases.length, loopback ? 6 : 5);
      assert(
        report.cases.every((c: { status: string }) => c.status === "PASS"),
      );
      assert.deepEqual(report.failures, []);
      assert.deepEqual(report.skips, []);
      return {
        report: join(destination, "result.json"),
        cases: report.cases,
        inventory: report.inventory.devices,
        mode,
        package: path,
        loopback: report.loopback,
      };
    },
  })),
  [
    process.argv[1]!,
    helper,
    "scripts/engine/audio2_loopback_observer.py",
    "docs/testing/R16-ORDINARY-AUDIO2-PROCESS.json",
    receipt,
    rust.report,
    ...measurementInputs,
    ...Object.keys(delivery.hashes),
    ...Object.keys(rust.binaries),
    ...packages.flatMap((p) =>
      readdirSync(dirname(p.path), { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => join(f.parentPath, f.name)),
    ),
  ],
  () => files,
);
