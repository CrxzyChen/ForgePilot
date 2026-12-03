import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { RuntimePublicationPortOwner } from "../../studio/electron/runtime-publication-port-owner.ts";
import { RuntimePublicationCharge } from "../../studio/electron/runtime-publication-charge.ts";
import type { RuntimePublicationDelivery } from "../../studio/workspace/native-runtime-controller-transport.ts";

const baseline = process.argv.includes("--baseline");
const base = resolve("artifacts/engine-product/N02");
mkdirSync(base, { recursive: true });
const out = mkdtempSync(
  join(base, baseline ? "port-bounds-before-" : "port-bounds-"),
);
const paths = [
  "scripts/engine-product/check-port-bounds.ts",
  "studio/electron/runtime-publication-port-owner.ts",
  "studio/electron/runtime-publication-charge.ts",
  "studio/electron/runtime-publication-port.ts",
  "studio/electron/runtime-controller-port-layout.ts",
  "docs/development/contracts/N02-PRESENTATION-BOUNDS.json",
];
const hashes = Object.fromEntries(
  paths.map((p) => [
    p,
    createHash("sha256").update(readFileSync(p)).digest("hex"),
  ]),
);
if (baseline)
  for (const [i, p] of paths.entries())
    writeFileSync(join(out, `${i}.source`), readFileSync(p));
const version = "runtime-publication-port/1";
const delivery: RuntimePublicationDelivery = {
  version: "runtime-publication/1",
  runtime: {
    status: "stopped",
    tick: 0,
    seed: 1,
    durationMs: null,
    stateHash: null,
  },
  render: { kind: "replace", snapshot: undefined },
};
class Port extends EventEmitter {
  sent: unknown[] = [];
  closed = 0;
  postMessage(value: unknown) {
    this.sent.push(value);
  }
  start() {}
  close() {
    this.closed++;
  }
}
function fixture() {
  const port = new Port(),
    retired: string[] = [];
  let now = 0;
  let next = 0;
  const timers = new Map<number, { at: number; call: () => void }>();
  const clock = {
    now: () => now,
    set: (call: () => void, ms: number) => {
      const id = ++next;
      timers.set(id, { at: now + ms, call });
      return id;
    },
    clear: (id: unknown) => {
      timers.delete(id as number);
    },
  };
  const owner = new RuntimePublicationPortOwner(
    port,
    {
      alive: () => true,
      refresh: () => owner.publish(delivery),
      retired: (reason: string) => retired.push(reason),
    },
    { clock },
  );
  const control = (value: unknown) => port.emit("message", { data: value });
  control({ version, kind: "refresh", request: 1 });
  return {
    port,
    owner,
    retired,
    control,
    timers,
    advance(ms: number) {
      now += ms;
      // eslint-disable-next-line unicorn/no-useless-spread -- Timer callbacks mutate this map; only run the timers present at entry.
      for (const [id, t] of [...timers])
        if (t.at <= now) {
          timers.delete(id);
          t.call();
        }
    },
  };
}
const cases: { id: string; status: string; error?: string }[] = [];
function test(id: string, run: () => void) {
  try {
    run();
    cases.push({ id, status: "PASS" });
  } catch (e) {
    cases.push({ id, status: "FAIL", error: String(e) });
  }
}
test("oversized-publication-rejected-before-native-send", () => {
  const f = fixture();
  try {
    const before = f.port.sent.length;
    f.owner.publish({
      ...delivery,
      runtime: { ...delivery.runtime, stateHash: "x".repeat(3 * 1024 * 1024) },
    });
    assert.deepEqual(f.retired, ["RUNTIME_PORT_MESSAGE_BYTES"]);
    assert.equal(f.port.sent.length, before);
  } finally {
    f.owner.close("test-cleanup");
  }
});
test("aggregate-bytes-reject-before-count-cap", () => {
  const f = fixture();
  try {
    const packet = {
      ...delivery,
      runtime: { ...delivery.runtime, stateHash: "x".repeat(1024 * 1024) },
    };
    for (let i = 0; i < 64 && !f.retired.length; i++) f.owner.publish(packet);
    assert.deepEqual(f.retired, ["RUNTIME_PORT_PENDING_BYTES"]);
    assert(f.owner.work.sent < 256);
  } finally {
    f.owner.close("test-cleanup");
  }
});
test("oldest-unacknowledged-deadline-fires-without-more-publications", () => {
  const f = fixture();
  try {
    f.advance(4999);
    assert.deepEqual(f.retired, []);
    f.advance(1);
    assert.deepEqual(f.retired, ["RUNTIME_PORT_ACK_TIMEOUT"]);
    assert.equal(f.port.closed, 1);
    assert.equal(f.timers.size, 0);
  } finally {
    f.owner.close("test-cleanup");
  }
});
test("ack-releases-charge-and-deadline-moves-to-next-oldest", () => {
  const f = fixture();
  try {
    f.advance(2000);
    f.owner.publish(delivery);
    f.control({ version, kind: "ack", serial: 1 });
    assert(f.owner.work.pendingChargedBytes > 0);
    assert(f.owner.work.pendingChargedBytes < f.owner.work.peakChargedBytes);
    f.advance(3000);
    assert.deepEqual(f.retired, []);
    f.advance(2000);
    assert.deepEqual(f.retired, ["RUNTIME_PORT_ACK_TIMEOUT"]);
  } finally {
    f.owner.close("test-cleanup");
  }
});
test("close-disposes-timer-ledger-and-rejects-late-callbacks", () => {
  const f = fixture();
  try {
    assert.equal(f.timers.size, 1);
    const callback = [...f.timers.values()][0]!.call;
    f.owner.close("test-close");
    assert.equal(f.timers.size, 0);
    assert.equal(f.owner.work.pending, 0);
    callback();
    f.owner.publish(delivery);
    assert.deepEqual(f.retired, ["test-close"]);
    assert.equal(f.port.closed, 1);
    assert.equal(f.owner.work.terminal?.outcome, "unconfirmed");
    assert.equal(f.owner.work.terminal?.count, 1);
    assert.equal(f.owner.work.terminal?.firstSerial, 1);
    assert.equal(f.owner.work.terminal?.lastSerial, 1);
  } finally {
    f.owner.close("test-cleanup");
  }
});
test("binary-charge-full-backing-store-and-exact-message-boundary", () => {
  const charge = new RuntimePublicationCharge();
  const buffer = new ArrayBuffer(1024);
  const value = { values: new Uint8Array(buffer, 0, 1) };
  const measured = charge.measure(value, 4096);
  assert(measured.bytes >= 1024);
  assert.equal(charge.measure(value, measured.bytes).bytes, measured.bytes);
  assert.throws(
    () => charge.measure(value, measured.bytes - 1),
    /MESSAGE_BYTES/,
  );
});
test("only-deep-immutable-buffer-free-subtrees-cache-charge", () => {
  const charge = new RuntimePublicationCharge();
  const frozen = Object.freeze({
    rows: Object.freeze(
      Array.from({ length: 100 }, () => Object.freeze({ value: "abc" })),
    ),
  });
  const first = charge.measure(frozen, 65536),
    second = charge.measure(frozen, 65536);
  assert.equal(first.bytes, second.bytes);
  assert(second.visited < first.visited);
  const mutable = { text: "a" };
  const shallow = Object.freeze({ mutable });
  const before = charge.measure(shallow, 65536).bytes;
  mutable.text = "a".repeat(1024);
  assert(charge.measure(shallow, 65536).bytes > before);
  const buffer = new ArrayBuffer(8, { maxByteLength: 1024 }),
    holder = Object.freeze({ buffer });
  const small = charge.measure(holder, 4096).bytes;
  buffer.resize(1024);
  assert.equal(charge.measure(holder, 4096).bytes - small, 1016);
});
test("cycles-accessors-and-overdeep-graphs-reject-without-executing-accessors", () => {
  const charge = new RuntimePublicationCharge(),
    cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  assert.throws(() => charge.measure(cycle, 65536), /CHARGE_CYCLE/);
  let calls = 0;
  const getter = {
    get value() {
      calls++;
      return 1;
    },
  };
  assert.throws(() => charge.measure(getter, 65536), /CHARGE_ACCESSOR/);
  assert.equal(calls, 0);
  let deep: unknown = 0;
  for (let i = 0; i < 130; i++) deep = { child: deep };
  assert.throws(() => charge.measure(deep, 65536), /CHARGE_LIMIT/);
});
test("refresh-traffic-cannot-extend-oldest-deadline", () => {
  const f = fixture();
  try {
    f.advance(4999);
    f.control({ version, kind: "refresh", request: 2 });
    f.advance(1);
    assert.deepEqual(f.retired, ["RUNTIME_PORT_ACK_TIMEOUT"]);
    assert.equal(f.owner.work.terminal?.count, 2);
    f.control({ version, kind: "ack", serial: 1 });
    assert.equal(f.owner.work.acknowledged, 0);
  } finally {
    f.owner.close("test-cleanup");
  }
});
const status = cases.every((c) => c.status === "PASS") ? "PASS" : "FAIL";
writeFileSync(
  join(out, "result.json"),
  JSON.stringify(
    { status, baseline, cases, hashes, qualification: "NOT_RUN" },
    null,
    2,
  ) + "\n",
);
console.log(JSON.stringify({ status, out, cases }));
assert(baseline ? cases.some((c) => c.status === "FAIL") : status === "PASS");
