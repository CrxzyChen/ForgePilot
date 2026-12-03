import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";
const rust = verifiedRustRegression();
const input = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as Record<
  string,
  string
>;
const base = resolve("artifacts/engine-product/N01");
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, "safety-acceptance-"));
const hash = (p: string) =>
  createHash("sha256").update(readFileSync(p)).digest("hex");
const own = [
  "scripts/engine-product/accept-schedule-safety.ts",
  "scripts/engine-product/check-host-schedule.ts",
  "scripts/engine-product/check-host-protocol.ts",
  "scripts/engine-product/check-player-slow-window.py",
  "studio/runtime-host/native-host-scheduler.ts",
  "docs/development/contracts/N01-HOST-SCHEDULE.md",
];
const hashes = Object.fromEntries(own.map((p) => [p, hash(p)]));
const report: Record<string, unknown> = {
  identity: "engine-product-schedule-safety-acceptance/1",
  task: "N01-03",
  status: "FAIL",
  qualification: "NOT_RUN",
  rustReport: rust.report,
  hashes: { ...rust.hashes, ...rust.binaries, ...hashes },
  receipts: input,
  limitations: [
    "Posted HWND messages are not physical input or scan-out latency qualification.",
    "Studio forced process retirement preserves an unconfirmed in-flight input when the native receipt is lost; it never relabels it applied or cancelled. The retired session cannot continue.",
  ],
  ignored: rust.ignored,
};
try {
  const receipts = Object.fromEntries(
    Object.entries(input).map(([name, path]) => [
      name,
      JSON.parse(readFileSync(path, "utf8")),
    ]),
  );
  for (const [name, path] of Object.entries(input)) {
    const r = JSON.parse(readFileSync(path, "utf8"));
    assert.equal(
      r.status,
      name === "fullQueue" ? "RELEASE_STATE_PASS" : "PASS",
      name,
    );
    for (const [source, sha] of Object.entries({
      ...r.hashes,
      ...r.fixtureHashes,
    }))
      assert.equal(hash(source), sha, source);
    if (r.changed) assert.deepEqual(r.changed, []);
    if (r.failures) assert.deepEqual(r.failures, []);
    if (r.skips) assert.deepEqual(r.skips, []);
    receipts[name] = r;
  }
  const { playerClose, playerOverload, studioSlow, audit, restore, fullQueue } =
    receipts;
  assert.equal(playerClose.mode, "close");
  assert.equal(playerClose.checks.length, 2);
  assert.equal(playerOverload.mode, "overload");
  assert.equal(playerOverload.checks.length, 4);
  assert(playerOverload.recoverySteps >= 20);
  for (const p of [playerClose, playerOverload]) {
    assert.equal(p.audit.accepted, p.audit.applied + p.audit.cancelled);
    assert.equal(p.audit.rejected, 0);
    assert.equal(p.exitCode, 0);
    assert(p.inputServiceMs <= 100);
    assert(p.closeMs <= 2000);
  }
  assert.equal(studioSlow.runs.length, 3);
  assert.equal(studioSlow.notRunTrials, 0);
  assert(studioSlow.hashesVerified);
  for (const r of studioSlow.runs) {
    assert.equal(r.status, "PASS");
    assert(r.nativeCpuMs >= 50);
    assert(r.pendingDurationMs >= 500);
    assert(r.inputMs.every((ms: number) => ms <= 100));
    assert(r.stopAcknowledgedMs <= 100);
    assert(r.stopCompletedMs <= 1000);
    assert.equal(r.input.accepted, 256);
    assert.equal(r.input.cancelled, 255);
    assert.equal(r.input.unconfirmed, 1);
    assert.equal(r.input.applied, 0);
    assert.equal(r.input.queued, 0);
    assert.equal(r.input.inFlight, 0);
  }
  assert.equal(audit.traces.length, 10);
  assert(audit.hashesVerified);
  for (const t of audit.traces) {
    const a = (t.result ?? t).inputAudit;
    assert.equal(
      a.accepted,
      a.applied + a.cancelled + a.unconfirmed + a.queued + a.inFlight,
    );
  }
  for (const [r, status] of [
    [restore, "PASS"],
    [fullQueue, "RELEASE_STATE_PASS"],
  ] as const) {
    assert.equal(r.runs.length, 3);
    assert(r.runs.every((v: { status: string }) => v.status === status));
  }
  const required = [
    "catch_up_yields_and_overload_preserves_debt",
    "pause_step_restore_and_failure_have_explicit_boundaries",
    "slow_worker_keeps_controls_live_and_cancels_accepted_inputs",
    "full_consumer_queue_is_bounded_overloads_and_cancel_has_reserved_terminal",
    "scheduled_window_failed_session_loads_explicitly_and_resumes_once",
    "scheduled_scene_replacement_retires_old_sdk_queue_before_new_tick",
  ];
  for (const n of required)
    assert(
      rust.runs
        .flatMap((r: { cases: { name: string; status: string }[] }) => r.cases)
        .some(
          (c: { name: string; status: string }) =>
            c.name.endsWith("::" + n) && c.status === "ok",
        ),
      n,
    );
  report.requiredRustCases = required;
  const runs = [];
  for (const script of ["check-host-schedule.ts", "check-host-protocol.ts"]) {
    const r = spawnSync(
      process.execPath,
      ["scripts/engine-product/" + script],
      { encoding: "utf8", windowsHide: true, timeout: 15000 },
    );
    const log = join(output, script + ".log");
    writeFileSync(log, r.stdout + r.stderr);
    runs.push({ script, exit: r.status, log, sha256: hash(log) });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  }
  const port = JSON.parse(
    readFileSync("artifacts/engine-product/N01/native-host-port.json", "utf8"),
  );
  assert.equal(port.checks.length, 6);
  assert.equal(port.singleSessionMaxActive, 1);
  assert.deepEqual(port.failures, []);
  writeFileSync(
    join(output, "native-host-port.json"),
    JSON.stringify(port, null, 2) + "\n",
  );
  report.runs = runs;
  report.criteria = [
    {
      id: "N01-03-A1",
      status: "PASS",
      basis:
        "Injected short/boundary trajectories plus actual 500ms window hold, overload refusal and explicit debt drain; ordered commits are retained.",
    },
    {
      id: "N01-03-A2",
      status: "PASS",
      basis:
        "Real Player input/focus/close during held worker and real CPU-bound Studio script with bounded input and stop; final accounting preserves explicit unconfirmed outcomes on lost native receipts.",
    },
    {
      id: "N01-03-A3",
      status: "PASS",
      basis:
        "Real failed-world load/replacement and old SDK queue retirement; actual port stale epoch/duplicate rejection and late callback isolation; Studio lost/delayed replies retain correct accounting.",
    },
  ];
  assert.deepEqual(Object.fromEntries(own.map((p) => [p, hash(p)])), hashes);
  verifiedRustRegression();
  report.receiptHashes = Object.fromEntries(
    Object.entries(input).map(([n, p]) => [n, { path: p, sha256: hash(p) }]),
  );
  report.status = "PASS";
} catch (error) {
  report.error = String(error);
}
writeFileSync(
  join(output, "result.json"),
  JSON.stringify(report, null, 2) + "\n",
);
console.log(
  JSON.stringify({ status: report.status, output, error: report.error }),
);
assert.equal(report.status, "PASS");
