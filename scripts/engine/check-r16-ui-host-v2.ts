import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { NativeUiHostV2 } from "../../studio/runtime-host/native-ui-host-v2.ts";
import { NativeUiSessionOwnerV2 } from "../../studio/runtime-host/native-ui-session-owner-v2.ts";
import { NativeUiPublicationReceiverV2 } from "../../studio/presentation/native-ui-publication-v2.ts";
import { NativeRuntimeClient } from "../../studio/runtime-host/adapters/native-runtime-client.ts";
import {
  prepareNativeUiLayoutSourceV2,
  prepareNativeUiOpenV2,
} from "../../studio/compiler/native-ui-prepared-source-v2.ts";
import type { NativeUiPublicationV2 } from "../../studio/contracts/native-ui-publication-v2.ts";
import { copyNativeUiCommandV2 } from "../../studio/resource-validation/native-ui-command-v2.ts";
import { createUiAudioTargetFixture } from "./ui-audio-target-fixture.ts";
import { hashFile, readJson, runEngineGate } from "./evidence.ts";

mkdirSync("artifacts/engine-functional/r16-ui-host-v2", { recursive: true });
const out = mkdtempSync(
  resolve("artifacts/engine-functional/r16-ui-host-v2/run-"),
);
const dependencies = await build({
  entryPoints: ["scripts/engine/check-r16-ui-host-v2.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  metafile: true,
  logLevel: "silent",
});
const priorPath =
  process.argv[2] ??
  "artifacts/engine-functional/R16/ui-session-v2/run-M8H8YY/result.json";
const prior = readJson<{
  hashes: Record<string, string>;
  cases: Array<{
    details: { processBinary?: { path: string; sha256: string } };
  }>;
}>(priorPath);
const binary = prior.cases[0]!.details.processBinary!;
assert.equal(hashFile(binary.path), binary.sha256);
for (const [path, hash] of Object.entries(prior.hashes))
  if (
    path.replaceAll("\\", "/").startsWith("crates/ui/") ||
    [
      "Cargo.toml",
      "Cargo.lock",
      "rust-toolchain.toml",
      ".cargo/config.toml",
    ].includes(path)
  )
    assert.equal(hashFile(path), hash, path);
const fixture = createUiAudioTargetFixture(out);
const text = readFileSync(join(fixture.root, "ui/main.ui.json"), "utf8");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const source = prepareNativeUiLayoutSourceV2(text, sha(text));
const base = {
  executable: binary.path,
  projectRoot: fixture.root,
  observeWork: true,
};
const artifacts = [...fixture.files, binary.path];
const raw = (name: string, value: unknown) => {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  artifacts.push(path);
  return path;
};
const defer = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
};
const empty = {
  childProcesses: 0,
  activeRequests: 0,
  queuedRequests: 0,
  queuedBytes: 0,
  responseBufferBytes: 0,
  timeoutHandles: 0,
  hostPending: 0,
  hostQueuedBytes: 0,
  publicationsInFlight: 0,
  sourceNodes: 0,
  retainedNodes: 0,
};
const retire = async (host: NativeUiHostV2) => {
  await host.dispose();
  assert.deepEqual(host.residency, empty);
};
let initial: NativeUiPublicationV2;

class Fake extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  commands: Record<string, unknown>[] = [];
  frames: string[] = [];
  killed = false;
  respond: (command: Record<string, unknown>) => unknown;
  constructor(respond: (command: Record<string, unknown>) => unknown) {
    super();
    this.respond = respond;
  }
  stdin = Object.assign(new EventEmitter(), {
    write: (frame: string) => {
      const command = JSON.parse(frame).command as Record<string, unknown>;
      this.commands.push(command);
      this.frames.push(frame);
      queueMicrotask(() => {
        if (!this.killed)
          this.stdout.emit(
            "data",
            Buffer.from(
              JSON.stringify({ ok: true, value: this.respond(command) }) + "\n",
            ),
          );
      });
      return true;
    },
  });
  kill() {
    if (!this.killed) {
      this.killed = true;
      setImmediate(() => this.emit("close", null, "SIGTERM"));
    }
    return true;
  }
}
function fakeReply(command: Record<string, unknown>) {
  return command.op === "open"
    ? {
        session: command.session,
        revision: 0,
        nodes: initial.updates,
        focus: null,
        work: initial.work,
      }
    : {
        revision: (command.revision as number) + 1,
        delta: { updates: [], removed: [], order: null },
        focus: null,
        work: initial.work,
        ...(command.op === "input"
          ? { routed: { consumed: false, activated: null } }
          : {}),
      };
}
await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  "ui-host-v2",
  "EXPLICIT_LAYOUT_HOST_PRODUCER_NOT_RESOURCE_OR_WINDOW_DELIVERY",
  [
    {
      id: "real-host-source-identity-incremental-publications-and-original-receiver",
      async run() {
        const modeStates: unknown[][] = [];
        const modes: unknown[] = [];
        for (const observeWork of [true, false]) {
          let receiver: NativeUiPublicationReceiverV2 | undefined;
          const frames: NativeUiPublicationV2[] = [];
          const host = await NativeUiHostV2.open(
            {
              ...base,
              observeWork,
              publish: (p, signal) => {
                assert.equal(signal.aborted, false);
                receiver ??= new NativeUiPublicationReceiverV2({
                  token: p.token,
                  documentSha256: source.sha256,
                  nodes: source.nodes,
                  observeWork,
                });
                receiver.apply(p);
                frames.push(p);
              },
            },
            source,
            [1280, 720],
          );
          try {
            assert(receiver);
            if (observeWork) initial = frames[0]!;
            assert.equal(frames[0]!.documentSha256, sha(text));
            assert.equal(frames[0]!.sequence, 0);
            const states: unknown[] = [];
            const remember = () =>
              states.push({
                nodes: receiver!.snapshot(),
                focus: receiver!.focus,
              });
            remember();
            const leaf = await host.request({
              op: "patch",
              id: "row-000",
              text: "宿主提交",
            });
            assert.equal(leaf.publication!.updates.length, 1);
            assert.equal(leaf.publication!.order, null);
            remember();
            if (observeWork) {
              assert.equal(
                leaf.publication!.work!.layoutNodes,
                initial.work!.layoutNodes,
              );
              assert.equal(leaf.publication!.work!.stateNodes, 1);
            }
            for (const offset of [12, 24, 4320, 0]) {
              await host.request({ op: "scroll", id: "list", offset });
              remember();
            }
            for (let i = 0; i < 200; i++) {
              const replies = await Promise.all([
                host.request({
                  op: "input",
                  event: { type: "key_down", key: "tab", shift: false },
                }),
                host.request({
                  op: "input",
                  event: { type: "key_up", key: "tab" },
                }),
              ]);
              assert.equal(
                replies[0]!.publication!.focus,
                `row-${i.toString().padStart(3, "0")}`,
              );
              remember();
            }
            await host.request({
              op: "patch_document",
              patches: [
                { id: "list", visible: false },
                { id: "row-199", text: "屏幕外依然保存" },
              ],
            });
            remember();
            await host.request({
              op: "patch_batch",
              patches: [{ id: "list", visible: true }],
            });
            remember();
            await host.request({ op: "resize", viewport: [1920, 1080] });
            remember();
            await host.request({ op: "input", event: { type: "blur" } });
            remember();
            const snap = await host.request({ op: "snapshot" });
            assert(snap.publication!.reset);
            assert.equal(snap.publication!.baseSequence, null);
            const id = receiver!.order[0]!;
            const sequence = host.summary.sequence;
            const selected = await host.request({ op: "observe", ids: [id] });
            assert.deepEqual(selected.nodes, [receiver!.node(id)]);
            assert.equal(host.summary.sequence, sequence);
            const before = host.summary;
            await assert.rejects(
              host.request({
                op: "patch_batch",
                patches: [
                  { id: "row-000", text: "reject whole transaction" },
                  { id: "absent", text: "bad" },
                ],
              }),
              { code: "NATIVE_UI_PATCH" },
            );
            assert.deepEqual(host.summary, before);
            await host.request({
              op: "patch",
              id: "row-000",
              text: "仍可继续",
            });
            remember();
            modes.push({
              observeWork,
              pid: host.pid,
              frames: frames.length,
              work: host.work,
              summary: host.summary,
            });
            modeStates.push(states);
            raw("frames-" + observeWork, frames);
          } finally {
            await retire(host);
            receiver?.close();
          }
        }
        assert.deepEqual(modeStates[0], modeStates[1]);
        return {
          modes,
          states: raw("mode-states", modeStates),
          sourceSha256: source.sha256,
          scope: "ACTUAL_HOST_AND_PROCESS_LAYOUT_ONLY_NO_FONT_IMAGE_WINDOW",
        };
      },
    },
    {
      id: "bounded-ordered-delivery-detached-commands-and-close-cancellation",
      async run() {
        const held = defer(),
          entered = defer();
        const frames: NativeUiPublicationV2[] = [];
        let receiver: NativeUiPublicationReceiverV2 | undefined;
        const host = await NativeUiHostV2.open(
          {
            ...base,
            publish: async (p, signal) => {
              receiver ??= new NativeUiPublicationReceiverV2({
                token: p.token,
                documentSha256: source.sha256,
                nodes: source.nodes,
                observeWork: true,
              });
              if (p.sequence === 1) {
                entered.resolve();
                await held.promise;
              }
              if (!signal.aborted) {
                receiver.apply(p);
                frames.push(p);
              }
            },
          },
          source,
          [1280, 720],
        );
        try {
          const patch = {
            op: "patch" as const,
            id: "row-000",
            text: "owned before enqueue",
          };
          const first = host.request(patch);
          patch.text = "caller mutation";
          await entered.promise;
          const pending = Array.from({ length: 15 }, (_, i) =>
            host.request({ op: "patch", id: "row-001", text: `ordered ${i}` }),
          );
          await assert.rejects(host.request({ op: "snapshot" }), {
            code: "NATIVE_UI_HOST_QUEUE_LIMIT",
          });
          assert.equal(host.residency.hostPending, 16);
          assert.equal(host.residency.publicationsInFlight, 1);
          assert.equal(host.work.dispatchedRequests, 2);
          held.resolve();
          await first;
          await Promise.all(pending);
          assert.equal(receiver!.node("row-000")!.text, "owned before enqueue");
          assert.equal(receiver!.node("row-001")!.text, "ordered 14");
          assert.deepEqual(
            frames.map((p) => p.sequence),
            Array.from({ length: 17 }, (_, i) => i),
          );
          assert(frames.slice(1).every((p, i) => p.baseSequence === i));
        } finally {
          held.resolve();
          await retire(host);
          receiver?.close();
        }
        const cancelled = defer(),
          pendingDelivery = defer();
        let lateInstalls = 0;
        let signal: AbortSignal | undefined;
        const closing = await NativeUiHostV2.open(
          {
            ...base,
            publish: async (p, s) => {
              if (p.sequence === 1) {
                signal = s;
                pendingDelivery.resolve();
                await cancelled.promise;
                if (!s.aborted) lateInstalls++;
              }
            },
          },
          source,
          [1280, 720],
        );
        const active = assert.rejects(
          closing.request({
            op: "input",
            event: { type: "key_down", key: "enter", shift: false },
          }),
        );
        await pendingDelivery.promise;
        const queued = assert.rejects(
          closing.request({
            op: "input",
            event: { type: "key_up", key: "enter" },
          }),
        );
        await retire(closing);
        await Promise.all([active, queued]);
        assert.equal(signal!.aborted, true);
        assert.equal(closing.work.dispatchedRequests, 2);
        cancelled.resolve();
        await Promise.resolve();
        assert.equal(lateInstalls, 0);
        return {
          orderedFrames: raw("ordered-frames", frames),
          capacity: 16,
          maximumInFlight: 1,
          queuedCommandsDispatchedAfterClose: 0,
          lateInstalls,
          residency: empty,
        };
      },
    },
    {
      id: "malformed-native-replies-fail-before-publication-and-delivery-failures-retire",
      async run() {
        assert(
          initial,
          "Real initial publication unavailable; preserve prerequisite failure.",
        );
        const node = () =>
          structuredClone(initial.updates.find((n) => n.kind === "button")!);
        const mutations: Array<
          [string, (reply: Record<string, unknown>) => void]
        > = [
          [
            "revision",
            (r) => {
              r.revision = 99;
            },
          ],
          [
            "extra",
            (r) => {
              r.extra = true;
            },
          ],
          [
            "delta-shape",
            (r) => {
              r.delta = { updates: [], removed: [] };
            },
          ],
          [
            "unknown-node",
            (r) => {
              const n = node();
              Object.assign(n, { id: "absent" });
              r.delta = { updates: [n], removed: [], order: null };
            },
          ],
          [
            "static-style",
            (r) => {
              const n = node();
              Object.assign(n, { text_style: { size: 24, align: "left" } });
              r.delta = { updates: [n], removed: [], order: null };
            },
          ],
          [
            "geometry",
            (r) => {
              const n = node();
              Object.assign(n, { bounds: { ...n.bounds, width: -1 } });
              r.delta = { updates: [n], removed: [], order: null };
            },
          ],
          [
            "remove-absent",
            (r) => {
              r.delta = { updates: [], removed: ["absent"], order: [] };
            },
          ],
          [
            "order",
            (r) => {
              r.delta = { updates: [], removed: [], order: ["absent"] };
            },
          ],
          [
            "focus",
            (r) => {
              r.focus = "absent";
            },
          ],
          [
            "work",
            (r) => {
              r.work = { ...initial.work, layoutNodes: 0 };
            },
          ],
          [
            "unconsumed-activation",
            (r) => {
              r.routed = { consumed: false, activated: node().id };
            },
          ],
          [
            "wrong-event-activation",
            (r) => {
              r.routed = { consumed: true, activated: node().id };
            },
          ],
        ];
        const results: unknown[] = [];
        for (const [name, mutate] of mutations) {
          const transport = new Fake((c) => {
            const r = fakeReply(c) as Record<string, unknown>;
            if (c.op !== "open") mutate(r);
            return r;
          });
          const frames: NativeUiPublicationV2[] = [];
          const host = await NativeUiHostV2.open(
            {
              ...base,
              transport,
              publish: (p) => {
                frames.push(p);
              },
            },
            source,
            [1280, 720],
          );
          const failure = await host
            .request({ op: "input", event: { type: "blur" } })
            .then(
              () => assert.fail(name),
              (e: unknown) => e as { code: string },
            );
          await assert.rejects(host.request({ op: "snapshot" }));
          await retire(host);
          assert.equal(frames.length, 1);
          assert.equal(transport.commands.length, 2);
          results.push({
            name,
            error: failure.code,
            commands: transport.commands.length,
            delivered: frames.length,
            residency: host.residency,
          });
        }
        for (const timeout of [false, true]) {
          const transport = new Fake(fakeReply);
          const entered = defer();
          const host = await NativeUiHostV2.open(
            {
              ...base,
              transport,
              deliveryTimeoutMs: 30,
              publish: (p) => {
                if (p.sequence === 0) return;
                entered.resolve();
                if (timeout) return new Promise<void>(() => {});
                throw new Error("delivery failed");
              },
            },
            source,
            [1280, 720],
          );
          const first = assert.rejects(
            host.request({ op: "patch", id: "row-000", text: "changed" }),
            timeout
              ? { code: "NATIVE_UI_DELIVERY_TIMEOUT" }
              : /delivery failed/u,
          );
          await entered.promise;
          const later = assert.rejects(host.request({ op: "snapshot" }));
          await Promise.all([first, later]);
          await retire(host);
          assert.equal(transport.commands.length, 2);
          results.push({
            deliveryFailure: timeout ? "TIMEOUT" : "THREW",
            commands: transport.commands.length,
            residency: host.residency,
          });
        }
        return {
          injected: true,
          negativeReplies: mutations.length,
          deliveryFailureKinds: 2,
          details: raw("injected-failures", results),
        };
      },
    },
    {
      id: "raw-source-prepared-packet-isolation-and-token-replacement",
      async run() {
        assert(
          initial,
          "Real initial publication unavailable; preserve prerequisite failure.",
        );
        const packet = prepareNativeUiOpenV2(
          source,
          "ui-session:exact",
          [1280, 720],
          true,
        );
        assert.equal(packet.frame.split("\n").length, 2);
        assert.deepEqual(
          JSON.parse(packet.frame).command.document,
          JSON.parse(text),
        );
        const wire = packet.frame.slice(
          packet.frame.indexOf('"document":') + 11,
          packet.frame.lastIndexOf(',"viewport":'),
        );
        assert.equal(sha(wire), source.wireSha256);
        assert.equal(Buffer.byteLength(wire), source.wireBytes);
        assert.notEqual(source.sha256, source.wireSha256);
        const escaped = structuredClone(fixture.document);
        const escapedText = ' 空白 \r\n\t\\"汉字🙂 ';
        escaped.nodes.find((n) => n.id === "row-000")!.text = escapedText;
        const formatted = JSON.stringify(escaped, null, "\t").replace(
          '"size": 16',
          '"size": 1.6e1',
        );
        const escapedSource = prepareNativeUiLayoutSourceV2(
          formatted,
          sha(formatted),
        );
        const escapedPacket = prepareNativeUiOpenV2(
          escapedSource,
          "ui-session:escapes",
          [1280, 720],
          true,
        );
        assert.equal(escapedPacket.frame.split("\n").length, 2);
        assert(escapedPacket.frame.includes('"size":1.6e1'));
        let actualText: string | undefined;
        const escapedHost = await NativeUiHostV2.open(
          {
            ...base,
            publish: (p) => {
              actualText = p.updates.find((n) => n.id === "row-000")?.text;
            },
          },
          escapedSource,
          [1280, 720],
        );
        assert.equal(actualText, escapedText);
        await retire(escapedHost);
        const duplicate = JSON.stringify(fixture.document).replace(
          '"version":"native-ui-document/2"',
          '"version":"native-ui-document/2","version":"native-ui-document/2"',
        );
        const duplicateSource = prepareNativeUiLayoutSourceV2(
          duplicate,
          sha(duplicate),
        );
        let published = 0;
        await assert.rejects(
          NativeUiHostV2.open(
            {
              ...base,
              publish: () => {
                published++;
              },
            },
            duplicateSource,
            [1280, 720],
          ),
          { code: "NATIVE_UI_SOURCE" },
        );
        assert.equal(published, 0);
        assert.throws(
          () => prepareNativeUiLayoutSourceV2(text, "0".repeat(64)),
          { code: "NATIVE_UI_SOURCE_INVALID" },
        );
        const fake = new Fake(fakeReply);
        const client = new NativeRuntimeClient({
          ...base,
          transport: fake,
          protocol: "native-ui-session/2",
        });
        await assert.rejects(client.requestPreparedUiOpenV2({ ...packet }), {
          code: "NATIVE_CLIENT_REQUEST",
        });
        assert.equal(fake.frames.length, 0);
        await client.dispose();
        const otherFake = new Fake(fakeReply);
        const other = new NativeRuntimeClient({
          ...base,
          transport: otherFake,
          protocol: "native-session/6",
        });
        await assert.rejects(other.requestPreparedUiOpenV2(packet), {
          code: "NATIVE_CLIENT_PROTOCOL",
        });
        assert.equal(otherFake.frames.length, 0);
        await other.dispose();
        let accessorCalls = 0;
        const getter = {
          op: "patch",
          id: "row-000",
          get text() {
            accessorCalls++;
            return "bad";
          },
        };
        assert.throws(() => copyNativeUiCommandV2(getter));
        assert.equal(accessorCalls, 0);
        const entered = defer(),
          release = defer();
        let firstToken: string | undefined;
        const received: string[] = [];
        const owner = new NativeUiSessionOwnerV2({
          ...base,
          publish: async (p, signal) => {
            if (firstToken === undefined) {
              firstToken = p.token;
              entered.resolve();
              await release.promise;
            }
            if (!signal.aborted) received.push(p.token);
          },
        });
        const first = owner.open(source, [1280, 720]);
        const cancelled = assert.rejects(first);
        await entered.promise;
        const next = await owner.open(source, [1280, 720]);
        await cancelled;
        assert.notEqual(next.token, firstToken);
        assert(owner.owns(next.token));
        assert(!owner.owns(firstToken!));
        await assert.rejects(owner.request(firstToken!, { op: "snapshot" }), {
          code: "NATIVE_UI_SESSION_STALE",
        });
        await assert.rejects(owner.closeToken(firstToken!), {
          code: "NATIVE_UI_SESSION_STALE",
        });
        assert(owner.owns(next.token));
        release.resolve();
        await Promise.resolve();
        assert(!received.includes(firstToken!));
        await owner.request(next.token, {
          op: "patch",
          id: "row-000",
          text: "replacement owns request",
        });
        await owner.closeToken(next.token);
        assert.equal(owner.summary, undefined);
        return {
          documentTokensPreserved: true,
          sourceSha256: source.sha256,
          wireSha256: source.wireSha256,
          duplicateSourceRejectedByActualRust: true,
          forgedPacketsSent: 0,
          getterInvocations: accessorCalls,
          retiredToken: firstToken,
          freshToken: next.token,
          received: raw("owner-publication-tokens", received),
        };
      },
    },
    {
      id: "original-publication-negatives-and-v1-client-regressions",
      run() {
        const children: unknown[] = [];
        for (const [name, script] of [
          ["publication", "scripts/engine/check-r16-ui-publication.ts"],
          ["v1-client", "scripts/check-r10-ui-client.ts"],
        ] as const) {
          const run = spawnSync(process.execPath, [script], {
            encoding: "utf8",
            windowsHide: true,
            timeout: 180000,
            maxBuffer: 8 * 1024 * 1024,
          });
          raw(name + "-run", {
            command: [process.execPath, script],
            exit: run.status,
            error: run.error?.message,
            stdout: run.stdout,
            stderr: run.stderr,
          });
          assert(!run.error);
          assert.equal(run.status, 0, run.stdout + run.stderr);
          const reportPath =
            name === "publication"
              ? join(
                  run.stdout.match(/(D:[^\r\n]*run-[^\r\n]*)/u)![1]!,
                  "result.json",
                )
              : join(
                  (JSON.parse(run.stdout.trim()) as { out: string }).out,
                  "result.json",
                );
          const report = readJson<{
            status: string;
            cases: unknown[];
            failures?: unknown[];
            skips?: unknown[];
            changedInputs?: unknown[];
          }>(reportPath);
          assert.equal(report.status, "PASS");
          assert.equal(report.cases.length, name === "publication" ? 4 : 6);
          if (name === "publication")
            assert.deepEqual(
              [report.failures, report.skips, report.changedInputs],
              [[], [], []],
            );
          artifacts.push(reportPath);
          children.push({
            name,
            report: reportPath,
            cases: report.cases.length,
          });
        }
        return { children };
      },
    },
  ],
  [
    ...new Set([
      ...Object.keys(dependencies.metafile!.inputs),
      priorPath,
      "scripts/engine/check-r16-ui-publication.ts",
      "scripts/check-r10-ui-client.ts",
      ...readdirSync("crates/ui", { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name)),
      "Cargo.toml",
      "Cargo.lock",
      "rust-toolchain.toml",
      ".cargo/config.toml",
      "package.json",
      "package-lock.json",
      "docs/design/R16-DELIVERY-CONTRACT.json",
      "docs/design/R16-TARGET-SOURCE-SEMANTICS.json",
    ]),
  ],
  () => artifacts,
);
