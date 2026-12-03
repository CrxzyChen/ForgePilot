import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";
import { sourceModuleFiles } from "../r10/architecture-source-imports.ts";

const base = resolve("artifacts/engine-product/N01");
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, "integration-acceptance-"));
const rust = verifiedRustRegression();
const hash = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
const paths = [
  ...new Set([
    "docs/development/contracts/N01-HOST-SCHEDULE.md",
    "artifacts/engine-product/N01/failure-baseline.json",
    "scripts/engine-product/accept-schedule-integration.ts",
    "scripts/engine-product/check-studio-ui-dispatch.ts",
    "docs/development/contracts/N01-STUDIO-UI-DISPATCH.md",
    "docs/development/contracts/N01-PLAYER-DISPATCH.md",
    "artifacts/engine-product/N01/player-dispatch-before/result.json",
    "target/debug/ui-runtime.exe",
    "target/debug/ui-runtime-v2.exe",
    "third-party/ai-game-sans-sc/AIGameSansSC.ttf",
    "scripts/engine-product/check-host-schedule.ts",
    "scripts/engine-product/check-host-protocol.ts",
    "scripts/engine-product/check-studio-schedule.ts",
    "scripts/engine-product/prepare-schedule-window.ts",
    "scripts/engine-product/check-player-window.py",
    "scripts/engine/runtime-fixture.ts",
    "scripts/engine/runtime-window-fixture.ts",
    ...[
      "studio/runtime-host",
      "studio/workspace",
      "studio/contracts",
      "studio/compiler",
      "studio/presentation",
      "studio/resource-validation",
    ].flatMap(sourceModuleFiles),
  ]),
];
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const runs: { command: string[]; exit: number | null; log: string }[] = [];
function run(executable: string, args: string[]) {
  const result = spawnSync(executable, args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const log = join(output, `${runs.length}.log`);
  writeFileSync(log, result.stdout + result.stderr);
  runs.push({ command: [executable, ...args], exit: result.status, log });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout.trim();
}
const criteria = [
  {
    id: "N01-02-A1",
    status: "NOT_RUN",
    basis:
      "Ordinary Studio control path and real Player window use the same runtime schedule; actual pause, step, resume, input and cancel checks.",
  },
  {
    id: "N01-02-A2",
    status: "NOT_RUN",
    basis:
      "Real native worker continues with no consumer, preserves ordered snapshots and input finality, reaches bounded overload. Studio UI1/UI2 held ports coalesce state without holding ticks. No claim of frame-rate or full N02 memory qualification.",
  },
  {
    id: "N01-02-A3",
    status: "NOT_RUN",
    basis:
      "Actual headless Player step path and independently stepped reference world agree with host-owned ordered commits; no window or GPU is created, and headless stepping takes no elapsed-time argument.",
  },
];
const report: Record<string, unknown> = {
  identity: "engine-product-schedule-integration-acceptance/1",
  task: "N01-02",
  status: "FAIL",
  rustReport: rust.report,
  hashes: { ...rust.hashes, ...rust.binaries, ...hashes },
  runs,
  criteria,
  qualification: "NOT_RUN",
  remaining: [
    "N01-03 complete slow Tick, focus loss, replacement and terminal input coverage",
    "N02 bounded presentation and reliable output delivery",
  ],
  ignored: rust.ignored,
};
try {
  const gates = process.argv.slice(2);
  assert.equal(
    gates.length,
    2,
    "Pass current dependency guard and composition result paths",
  );
  for (const [i, path] of gates.entries()) {
    const gate = JSON.parse(readFileSync(path, "utf8"));
    assert.equal(gate.item, ["P68-01", "P67-03"][i]);
    assert.equal(gate.status, "PASS");
    assert.equal(gate.cases.length, 4);
    assert(gate.cases.every((c: { status: string }) => c.status === "PASS"));
    assert.deepEqual(gate.failures, []);
    assert.deepEqual(gate.skips, []);
    assert.deepEqual(gate.changedInputs, []);
    for (const [input, sha] of Object.entries(gate.hashes))
      assert.equal(hash(input), sha, input);
  }
  report.structuralAndHeadlessReceipts = gates;
  report.structuralAndHeadlessHashes = Object.fromEntries(
    gates.map((p) => [p, hash(p)]),
  );
  const required = [
    "early_wake_and_single_flight_preserve_accumulated_deadline",
    "player_clock_adapter_matches_shared_core_under_late_wakes",
    "independent_host_commits_without_consumer_and_preserves_input_order",
    "full_consumer_queue_is_bounded_overloads_and_cancel_has_reserved_terminal",
    "slow_worker_keeps_controls_live_and_cancels_accepted_inputs",
    "independent_host_save_load_keeps_order_and_requires_restore_consumption",
    "scheduled_window_input_sdk_save_restore_and_close_use_host_owner",
    "scheduled_window_failed_session_loads_explicitly_and_resumes_once",
    "scheduled_scene_replacement_retires_old_sdk_queue_before_new_tick",
    "native_player_live_steps_reuse_host_and_render_cache",
  ];
  for (const name of required)
    assert(
      rust.runs
        .flatMap((r: { cases: { name: string; status: string }[] }) => r.cases)
        .some(
          (c: { name: string; status: string }) =>
            c.name.endsWith("::" + name) && c.status === "ok",
        ),
      name,
    );
  report.requiredRustCases = required;
  const children: string[] = [];
  for (const [script, args, count] of [
    ["check-studio-schedule.ts", [], 4],
    ["check-studio-ui-dispatch.ts", [], 6],
    ["check-studio-ui-dispatch.ts", ["--ui2"], 6],
  ] as const) {
    const info = JSON.parse(
      run(process.execPath, ["scripts/engine-product/" + script, ...args]),
    );
    const path = join(info.output, "result.json");
    const child = JSON.parse(readFileSync(path, "utf8"));
    assert.equal(child.status, "PASS");
    assert.equal(child.checks.length, count);
    assert.deepEqual(child.failures, []);
    assert.deepEqual(child.skips, []);
    for (const [path, sha] of Object.entries(child.hashes ?? {}))
      assert.equal(hash(path), sha, path);
    children.push(path);
  }
  report.children = children;
  report.childHashes = Object.fromEntries(children.map((p) => [p, hash(p)]));
  const windowOutput = run(process.execPath, [
    "scripts/engine-product/prepare-schedule-window.ts",
  ]);
  run("python", [
    "-X",
    "utf8",
    "scripts/engine-product/check-player-window.py",
    windowOutput,
  ]);
  report.playerWindow = join(windowOutput, "result.json");
  const window = JSON.parse(
    readFileSync(join(windowOutput, "result.json"), "utf8"),
  );
  assert.equal(window.status, "PASS");
  assert.equal(window.checks.length, 3);
  const fixture = JSON.parse(
    readFileSync(join(windowOutput, "fixture.json"), "utf8"),
  );
  report.fixtureHashes = Object.fromEntries(
    fixture.files.map((p: string) => [p, hash(p)]),
  );
  assert.deepEqual(
    Object.fromEntries(paths.map((p) => [p, hash(p)])),
    hashes,
    "Source changed during acceptance",
  );
  verifiedRustRegression();
  criteria.forEach((c) => {
    c.status = "PASS";
  });
  report.status = "PASS";
} catch (error) {
  report.error = String(error);
} finally {
  report.artifactHashes = Object.fromEntries(
    runs.map((r) => [r.log, hash(r.log)]),
  );
  writeFileSync(
    join(output, "result.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
}
console.log({ status: report.status, output, criteria });
assert.equal(report.status, "PASS", output);
