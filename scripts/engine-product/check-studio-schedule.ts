import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { NativeStudioRuntime } from "../../studio/workspace/runtime-control-service.ts";
import { createRuntimeFixture } from "../engine/runtime-fixture.ts";
const base = resolve("artifacts/engine-product/N01");
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, "studio-"));
const fixture = createRuntimeFixture(output);
const runtime = new NativeStudioRuntime(
  fixture.root,
  resolve("target/debug/game-runtime.exe"),
  () => {},
);
const checks: string[] = [];
async function progress(target: number) {
  for (let i = 0; i < 200; i++) {
    const s = runtime.summary();
    assert.notEqual(s.status, "failed", JSON.stringify(s));
    if (s.tick >= target) return;
    await delay(10);
  }
  throw Error("No continuous progress: " + JSON.stringify(runtime.summary()));
}
try {
  await runtime.execute("runtime.start", {
    scene: "scenes/main.game.json",
    ticks: 1,
    continuous: false,
  });
  const first = runtime.summary();
  assert.equal(first.tick, 1);
  assert.equal(first.status, "paused");
  await runtime.execute("runtime.step_tick", {});
  assert.equal(runtime.summary().tick, 2);
  checks.push("ordinary-native-start-and-step");
  await runtime.execute("runtime.resume", {});
  assert.equal(
    runtime.summary().tick,
    2,
    "continuous resume must not add a manual Tick",
  );
  await progress(7);
  runtime.queueInput({
    action: "fixture:action",
    value: 1,
    source: "keyboard",
  });
  await runtime.execute("runtime.pause", {});
  const frozen = runtime.summary().tick;
  await delay(80);
  assert.equal(runtime.summary().tick, frozen);
  assert.equal(runtime.summary().status, "paused");
  checks.push("shared-native-continuous-input-and-pause-barrier");
  await runtime.execute("runtime.step_tick", {});
  assert.equal(runtime.summary().tick, frozen + 1);
  await runtime.execute("runtime.resume", {});
  assert.equal(runtime.summary().tick, frozen + 1);
  await progress(frozen + 4);
  await runtime.execute("runtime.pause", {});
  checks.push("manual-step-debt-accounting-and-resume");
  await runtime.stop();
  assert.equal(runtime.summary().status, "stopped");
  await runtime.execute("runtime.start", {
    scene: "scenes/main.game.json",
  });
  assert.equal(
    runtime.summary().tick,
    0,
    "continuous start waits for common admission",
  );
  await progress(4);
  await runtime.stop();
  assert.equal(runtime.summary().status, "stopped");
  checks.push("stop-reopen-no-old-schedule");
  writeFileSync(
    join(output, "result.json"),
    JSON.stringify(
      {
        status: "PASS",
        checks,
        failures: [],
        skips: [],
        scope:
          "Actual NativeStudioRuntime and native child; not Electron window or performance qualification",
      },
      null,
      2,
    ) + "\n",
  );
  console.log(JSON.stringify({ status: "PASS", checks, output }));
} catch (error) {
  writeFileSync(
    join(output, "result.json"),
    JSON.stringify(
      {
        status: "FAIL",
        checks,
        error: String(error),
        state: runtime.summary(),
      },
      null,
      2,
    ) + "\n",
  );
  throw error;
} finally {
  await runtime.stop();
}
