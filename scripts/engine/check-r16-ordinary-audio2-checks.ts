import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";
import { hashFile, runEngineGate } from "./evidence.ts";

type Report = {
  status: string;
  cases: Array<{ status: string }>;
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
  sourceSnapshots?: Record<string, string>;
  failures: unknown[];
  skips: unknown[];
  changedInputs: unknown[];
};
const receipts: Array<[string, number]> = [
  [
    "artifacts/engine-functional/R16/ordinary-audio2-process/run-khFH17/result.json",
    5,
  ],
  [
    "artifacts/engine-functional/R16/ordinary-audio2-loopback/run-uzMhML/result.json",
    5,
  ],
  [
    "artifacts/engine-functional/R16/ordinary-studio-audio2-window/run-gjNJOM/result.json",
    2,
  ],
  [
    "artifacts/engine-functional/R16/audio2-catalog-identity/run-tWSWpD/result.json",
    2,
  ],
  ["artifacts/engine-functional/R16/audio2-output/run-hEjl1x/result.json", 11],
  ["artifacts/engine-functional/R16/audio2-device/run-FEJEQ0/result.json", 9],
  [
    "artifacts/engine-functional/R16/studio-audio-host/run-HWhi7V/result.json",
    9,
  ],
];
const baseline =
  "artifacts/engine-functional/R16/audio2-catalog-identity-baseline/run-0qEZIx/result.json";
const failures = [
  "artifacts/engine-functional/R16/ordinary-audio2-process/run-MEUqCI/result.json",
  "artifacts/engine-functional/R16/ordinary-studio-audio2-window/run-GGQHeq/result.json",
  "artifacts/engine-functional/R16/ordinary-studio-audio2-window/run-pMm5GS/result.json",
];
const inputs = [
  process.argv[1]!,
  "scripts/engine/check-r16-ordinary-audio2-process.ts",
  "scripts/engine/check-r16-ordinary-audio2-process.py",
  "scripts/engine/audio2_loopback_observer.py",
  "scripts/engine/wasapi-loopback-observer.rs",
  "scripts/engine/check-r16-ordinary-studio-audio2-window.ts",
  "scripts/engine/r16-studio-audio-window-probe.mjs",
  "scripts/engine/check-r16-audio2-catalog-identity.ts",
  "studio/electron/renderer/native-audio-output-v2.ts",
  baseline,
  ...failures,
  ...receipts.map(([p]) => p),
];
const base = resolve("artifacts/engine-functional/r16-ordinary-audio2-checks");
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, "run-")),
  artifacts: string[] = [];
const json = <T>(p: string) => JSON.parse(readFileSync(p, "utf8")) as T;
function verify(hashes: Record<string, string>) {
  for (const [p, h] of Object.entries(hashes)) assert.equal(hashFile(p), h, p);
  return Object.keys(hashes).length;
}
function command(name: string, args: string[]) {
  const result = spawnSync(process.execPath, args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const path = join(out, name + ".json");
  writeFileSync(
    path,
    JSON.stringify(
      {
        command: [process.execPath, ...args],
        exit: result.status,
        error: result.error?.message,
        stdout: result.stdout,
        stderr: result.stderr,
      },
      null,
      2,
    ),
  );
  artifacts.push(path);
  assert(!result.error, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return { path, stdout: result.stdout };
}
await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  "ordinary-audio2-checks",
  "CURRENT_ORDINARY_HOST_FUNCTIONAL_LOOPBACK_NOT_FROZEN_FULL_QUALIFICATION",
  [
    {
      id: "immutable-catalog-copy-failure-baseline",
      run() {
        const r = json<Report>(baseline);
        assert.equal(r.status, "FAIL");
        assert.equal(r.cases.length, 2);
        assert.equal(r.failures.length, 1);
        assert.equal(r.cases[0]!.status, "FAIL");
        const snapshots = Object.fromEntries(
          Object.entries(r.sourceSnapshots!).map(([p, snapshot]) => [
            join(dirname(baseline), snapshot),
            r.hashes[p]!,
          ]),
        );
        return { path: baseline, sources: verify(snapshots), failures: 1 };
      },
    },
    {
      id: "preserve-process-and-window-failures-before-repairs",
      run() {
        return failures.map((path) => {
          const r = json<Report>(path);
          assert.equal(r.status, "FAIL");
          assert(r.failures.length > 0);
          const snapshots = json<
            Record<string, { snapshot: string; sha256: string }>
          >(join(dirname(path), "failure-snapshots.json"));
          const original = new Map(
            Object.entries(r.hashes).map(([p, h]) => [resolve(p), h]),
          );
          for (const [p, s] of Object.entries(snapshots)) {
            assert.equal(hashFile(s.snapshot), s.sha256);
            assert.equal(s.sha256, original.get(resolve(p)));
          }
          verify(r.artifactHashes);
          return {
            path,
            failures: r.failures.length,
            snapshots: Object.keys(snapshots).length,
          };
        });
      },
    },
    {
      id: "unchanged-current-Rust-source-binaries-and-ignored-facts",
      run() {
        const rust = verifiedRustRegression();
        assert(
          rust.report.endsWith("run-CBhbHA/result.json") ||
            rust.report.endsWith("run-CBhbHA\\result.json"),
        );
        return {
          report: rust.report,
          binaries: verify(rust.binaries),
          total: 985,
          passed: 873,
          ignoredUnaccepted: 112,
          reasonNoRerun:
            "Only renderer output and measurement scripts changed; all Rust sources and binaries still match the completed full regression.",
        };
      },
    },
    {
      id: "current-both-hosts-signals-and-original-output-device-owner-checks",
      run() {
        return receipts.map(([path, count]) => {
          const r = json<Report>(path);
          assert.equal(r.status, "PASS");
          assert.equal(r.cases.length, count);
          assert(r.cases.every((c) => c.status === "PASS"));
          assert.equal(
            r.failures.length + r.skips.length + r.changedInputs.length,
            0,
          );
          return {
            path,
            cases: count,
            sources: verify(r.hashes),
            artifacts: verify(r.artifactHashes),
          };
        });
      },
    },
    {
      id: "complete-typescript",
      run: () =>
        command("types", ["node_modules/typescript/bin/tsc", "--noEmit"]),
    },
    {
      id: "targeted-lint",
      run: () =>
        command("lint", [
          "node_modules/oxlint/bin/oxlint",
          ...inputs.filter((p) => p.endsWith(".ts") || p.endsWith(".mjs")),
        ]),
    },
    {
      id: "actual-TS-Cargo-dependency-guard",
      run() {
        const r = command("guard", ["scripts/check-r10-architecture-guard.ts"]);
        const dir = r.stdout
          .match(/PASS P68-01: 4\/4 actual cases; (.+)/u)?.[1]
          ?.trim();
        assert(dir);
        const path = join(dir, "result.json"),
          report = json<Report>(path);
        assert.equal(report.status, "PASS");
        assert.equal(report.cases.length, 4);
        assert(report.cases.every((c) => c.status === "PASS"));
        artifacts.push(path);
        return { ...r, report: path };
      },
    },
  ],
  inputs,
  () => artifacts,
);
