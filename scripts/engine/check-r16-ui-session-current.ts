import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { createNativeUiClientV2 } from "../../studio/runtime-host/adapters/native-ui-client-v2.ts";
import { NativeRuntimeClient } from "../../studio/runtime-host/adapters/native-runtime-client.ts";
import { NativeUiPublicationReceiverV2 } from "../../studio/presentation/native-ui-publication-v2.ts";
import type {
  NativeUiNodeDescriptorV2,
  NativeUiNodeV2,
  NativeUiWorkV2,
} from "../../studio/contracts/native-ui-publication-v2.ts";
import { createUiAudioTargetFixture } from "./ui-audio-target-fixture.ts";
import { hashFile, readJson, runEngineGate } from "./evidence.ts";

mkdirSync("artifacts/engine-functional/r16-ui-session-current", { recursive: true });
const out = mkdtempSync(
  resolve("artifacts/engine-functional/r16-ui-session-current/run-"),
);
const dependencies = await build({
  entryPoints: ["scripts/engine/check-r16-ui-session-current.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  metafile: true,
  logLevel: "silent",
});
const artifacts: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  artifacts.push(path);
  return path;
}
function command(
  name: string,
  executable: string,
  args: string[],
  input?: string,
) {
  const run = spawnSync(executable, args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 32 * 1024 * 1024,
    ...(input === undefined ? {} : { input }),
  });
  const path = raw(name, {
    command: [executable, ...args],
    exit: run.status,
    error: run.error?.message,
    stdout: run.stdout,
    stderr: run.stderr,
  });
  assert(!run.error, run.error?.message);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return { run, path };
}
const emptyResidency = {
  childProcesses: 0,
  activeRequests: 0,
  queuedRequests: 0,
  queuedBytes: 0,
  responseBufferBytes: 0,
  timeoutHandles: 0,
};
const executable = join(out, "ui-runtime-v2.exe");
type Reply = {
  session?: string;
  revision: number;
  nodes?: NativeUiNodeV2[];
  delta?: {
    updates: NativeUiNodeV2[];
    removed: string[];
    order: string[] | null;
  };
  focus: string | null;
  work: NativeUiWorkV2 | null;
  routed?: { consumed: boolean; activated: string | null };
};
const unitIds = [
  "protocol::tests::safe_revision_exhaustion_preserves_state_and_still_allows_close",
  "tests::byte_framing_is_bounded_and_oversized_suffix_never_dispatches",
  "tests::exact_protocol_source_and_request_rejections_leave_session_unopened",
  "tests::input_capture_invalid_points_blur_close_and_fresh_tokens",
  "tests::ordered_mutations_observation_and_offscreen_state_are_atomic",
  "tests::semantic_tab_two_hundred_rows_and_observation_modes_match",
].sort();
const closeAndCheck = async (client: NativeRuntimeClient) => {
  await client.dispose();
  assert.deepEqual(client.residency, emptyResidency);
};

await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  "ui-session-current",
  "CURRENT_ADMISSION_ORIGINAL_SESSION_ASSERTIONS_NOT_WINDOW_QUALIFICATION",
  [
    {
      id: "current-public-admission-original-session-units-and-actual-binary",
      run() {
        command("rustc-version", "rustc", ["--version", "--verbose"]);
        command("cargo-version", "cargo", ["--version", "--verbose"]);
        const receipt = process.argv[2];
        assert(receipt, "Pass current public delivery admission receipt");
        const admission = readJson<{ status: string; cases: unknown[]; failures: unknown[]; skips: unknown[]; changedInputs: unknown[]; hashes: Record<string,string>; artifactHashes: Record<string,string> }>(receipt);
        assert.equal(admission.status, "PASS");
        assert.equal(admission.cases.length, 6);
        assert.deepEqual([admission.failures, admission.skips, admission.changedInputs], [[], [], []]);
        for (const [path, hash] of Object.entries({...admission.hashes, ...admission.artifactHashes})) assert.equal(hashFile(path), hash, path);
        artifacts.push(receipt);
        const tests = command("session-unit-tests", "cargo", [
          "test",
          "--locked",
          "-p",
          'ai-game-ui-host',
          "--bin",
          "ui-runtime-v2",
          "--",
          "--nocapture",
        ]);
        const cases = [
          ...tests.run.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu),
        ].map((m) => ({ id: m[1]!, status: m[2]! }));
        assert.deepEqual(cases.map((c) => c.id).sort(), unitIds);
        assert(cases.every((c) => c.status === "ok"));
        assert(
          tests.run.stdout.includes(
            "6 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out;",
          ),
        );
        const testBinary = tests.run.stderr.match(
          /Running unittests[^\r\n]*\(([^)]+\.exe)\)/u,
        )?.[1];
        assert(testBinary);
        const copiedTests = join(out, "ui-runtime-v2-tests.exe");
        copyFileSync(testBinary, copiedTests);
        artifacts.push(copiedTests);
        command("build-ui-binaries", "cargo", [
          "build",
          "--locked",
          "-p",
          'ai-game-ui-host',
          "--bins",
        ]);
        copyFileSync("target/debug/ui-runtime-v2.exe", executable);
        artifacts.push(executable);
        return {
          currentAdmission: receipt,
          cases,
          testBinary: { path: copiedTests, sha256: hashFile(copiedTests) },
          processBinary: { path: executable, sha256: hashFile(executable) },
        };
      },
    },
    {
      id: "real-process-deltas-focus-atomic-failures-and-thirty-reopens",
      async run() {
        const fixture = createUiAudioTargetFixture(out);
        artifacts.push(...fixture.files);
        const documentSha256 = hashFile(join(fixture.root, "ui/main.ui.json"));
        const nodes = fixture.document.nodes.map(
          ({ id, kind, text_style, image }) => ({
            id,
            kind,
            text_style,
            image,
          }),
        ) as NativeUiNodeDescriptorV2[];
        assert.equal(nodes.length, 204);
        const semantic: unknown[][] = [];
        const modes: unknown[] = [];
        for (const observed of [false, true]) {
          const client = createNativeUiClientV2({
            executable,
            projectRoot: fixture.root,
          });
          const transcript: unknown[] = [];
          const states: unknown[] = [];
          try {
            const token = `ui-session:actual-${observed}`;
            const receiver = new NativeUiPublicationReceiverV2({
              token,
              documentSha256,
              nodes,
              observeWork: observed,
            });
            let revision = 0,
              sequence = 0;
            const initial = await client.request<Reply>({
              op: "open",
              session: token,
              document: fixture.document,
              viewport: [1280, 720],
              observe_work: observed,
            });
            transcript.push({ op: "open", reply: initial });
            assert.equal(initial.revision, 0);
            assert.equal(initial.session, token);
            assert(initial.nodes);
            receiver.apply({
              version: "native-ui-publication/2",
              token,
              documentSha256,
              sequence,
              baseSequence: null,
              reset: true,
              updates: initial.nodes,
              removed: [],
              order: initial.nodes.map((n) => n.id),
              focus: initial.focus,
              diagnostics: [],
              work: initial.work,
            });
            const verify = async () => {
              const snapshot = await client.request<Reply>({
                op: "snapshot",
                session: token,
                revision,
              });
              assert.deepEqual(receiver.snapshot(), snapshot.nodes);
              assert.equal(receiver.focus, snapshot.focus);
              assert.deepEqual(receiver.work, snapshot.work);
              states.push({ nodes: snapshot.nodes, focus: snapshot.focus });
            };
            const mutate = async (operation: Record<string, unknown>) => {
              const reply = await client.request<Reply>({
                ...operation,
                session: token,
                revision,
              });
              assert.equal(reply.revision, revision + 1);
              assert(reply.delta);
              receiver.apply({
                version: "native-ui-publication/2",
                token,
                documentSha256,
                sequence: sequence + 1,
                baseSequence: sequence,
                reset: false,
                ...reply.delta,
                focus: reply.focus,
                diagnostics: [],
                work: reply.work,
              });
              revision = reply.revision;
              sequence++;
              transcript.push({ operation, reply });
              await verify();
              return reply;
            };
            await verify();
            const before = receiver.work;
            await mutate({
              op: "patch",
              id: "row-199",
              text: "屏幕外文本更新",
            });
            if (observed) {
              assert.equal(receiver.work!.layoutNodes, before!.layoutNodes);
              assert.equal(receiver.work!.stateNodes, before!.stateNodes + 1);
            }
            for (const offset of [12, 24, 4320, 0])
              await mutate({ op: "scroll", id: "list", offset });
            await mutate({
              op: "patch_batch",
              patches: [
                { id: "list", visible: false },
                { id: "row-000", text: "逐项文本" },
              ],
            });
            await mutate({
              op: "patch_document",
              patches: [
                { id: "list", visible: true },
                { id: "row-001", enabled: false },
              ],
            });
            await mutate({ op: "patch", id: "row-001", enabled: true });
            await mutate({ op: "resize", viewport: [1920, 1080] });
            for (let i = 0; i < 200; i++) {
              const down = await mutate({
                op: "input",
                event: { type: "key_down", key: "tab", shift: false },
              });
              assert.equal(down.focus, `row-${i.toString().padStart(3, "0")}`);
              await mutate({
                op: "input",
                event: { type: "key_up", key: "tab" },
              });
            }
            for (let i = 0; i < 20; i++) {
              const down = await mutate({
                op: "input",
                event: { type: "key_down", key: "tab", shift: true },
              });
              assert.equal(
                down.focus,
                `row-${(198 - i).toString().padStart(3, "0")}`,
              );
              await mutate({
                op: "input",
                event: { type: "key_up", key: "tab" },
              });
            }
            await mutate({ op: "wheel", point: [24, 96], delta: -1, unit: 1 });
            await mutate({ op: "input", event: { type: "blur" } });
            const unchanged = await client.request({
              op: "snapshot",
              session: token,
              revision,
            });
            const negatives = [
              { op: "snapshot", session: "ui-session:wrong" },
              { op: "snapshot", revision: revision - 1 },
              { op: "observe", ids: ["row-199", "row-199"] },
              { op: "observe", ids: ["absent"] },
              {
                op: "patch_batch",
                patches: [
                  { id: "row-000", text: "must rollback" },
                  { id: "absent", text: "bad" },
                ],
              },
              { op: "scroll", id: "list", offset: -1 },
              { op: "resize", viewport: [-1, 720] },
              { op: "wheel", point: [0, 0], delta: 1, unit: 3 },
              {
                op: "input",
                event: { type: "pointer_down", point: [1e10, 0] },
              },
              { op: "snapshot", revision: 9007199254740992 },
              { op: "snapshot", extra: true },
            ];
            for (const bad of negatives) {
              await assert.rejects(
                client.request({ session: token, revision, ...bad }),
              );
              assert.deepEqual(
                await client.request({
                  op: "snapshot",
                  session: token,
                  revision,
                }),
                unchanged,
              );
            }
            assert.deepEqual(
              await client.request({ op: "close", session: token, revision }),
              { closed: true },
            );
            receiver.close();
            await assert.rejects(
              client.request({ op: "snapshot", session: token, revision }),
              { code: "NATIVE_UI_SESSION" },
            );
            await assert.rejects(
              client.request({
                op: "open",
                session: token,
                document: fixture.document,
                viewport: [1280, 720],
                observe_work: observed,
              }),
              { code: "NATIVE_UI_SESSION_REUSED_OR_EXHAUSTED" },
            );
            const pid = client.pid;
            assert(pid);
            for (let cycle = 0; cycle < 30; cycle++) {
              const session = `ui-session:cycle-${cycle}`;
              const opened = await client.request<Reply>({
                op: "open",
                session,
                document: fixture.document,
                viewport: [1280, 720],
                observe_work: observed,
              });
              assert.equal(opened.revision, 0);
              assert.equal(opened.focus, null);
              assert.deepEqual(opened.nodes, initial.nodes);
              assert.deepEqual(opened.work, initial.work);
              const release = await client.request<Reply>({
                op: "input",
                session,
                revision: 0,
                event: { type: "key_up", key: "enter" },
              });
              assert.deepEqual(release.routed, {
                consumed: false,
                activated: null,
              });
              assert.deepEqual(
                await client.request({ op: "close", session, revision: 1 }),
                { closed: true },
              );
              assert.equal(client.pid, pid);
            }
            semantic.push(states);
            raw(`transcript-${observed}`, transcript);
            modes.push({
              observed,
              pid,
              publications: sequence + 1,
              negativeRequests: negatives.length,
              reopens: 30,
              work: client.work,
              scope: "HEADLESS_ONLY_NO_WINDOW_LIFECYCLE_QUALIFICATION",
            });
          } finally {
            await closeAndCheck(client);
          }
        }
        assert.deepEqual(semantic[0], semantic[1]);
        const statesPath = raw("observed-unobserved-states", semantic);
        return {
          modes,
          statesPath,
          observedStatesSha256: createHash("sha256")
            .update(JSON.stringify(semantic[0]))
            .digest("hex"),
          plainStatesSha256: createHash("sha256")
            .update(JSON.stringify(semantic[1]))
            .digest("hex"),
          publicationStamping: "TEST_COMPOSITION_ONLY_NOT_PRODUCTION_HOST",
        };
      },
    },
    {
      id: "frame-queue-timeout-and-cross-protocol-boundaries",
      async run() {
        for (const options of [
          { maxQueuedRequests: 17 },
          { maxFrameBytes: 8 * 1024 * 1024 + 1 },
        ])
          assert.throws(
            () =>
              new NativeRuntimeClient({
                executable,
                projectRoot: process.cwd(),
                protocol: "native-ui-session/2",
                ...options,
              }),
            { code: "NATIVE_CLIENT_BUDGET" },
          );
        class Silent extends EventEmitter {
          stdout = new EventEmitter();
          stderr = new EventEmitter();
          writes = 0;
          stdin = Object.assign(new EventEmitter(), {
            write: (_frame: string) => {
              this.writes++;
              return true;
            },
          });
          kill() {
            setImmediate(() => this.emit("close", null, "SIGTERM"));
            return true;
          }
        }
        const transport = new Silent();
        const silent = createNativeUiClientV2({
          executable,
          projectRoot: process.cwd(),
          transport,
          timeoutMs: 100,
        });
        const pending = Array.from({ length: 16 }, () =>
          assert.rejects(silent.request({ op: "snapshot" }), {
            code: "NATIVE_CLIENT_TIMEOUT",
          }),
        );
        await assert.rejects(silent.request({ op: "snapshot" }), {
          code: "NATIVE_CLIENT_QUEUE_LIMIT",
        });
        assert.equal(transport.writes, 1);
        assert.equal(silent.residency.queuedRequests, 15);
        await Promise.all(pending);
        await silent.closed;
        assert.deepEqual(silent.residency, emptyResidency);
        await assert.rejects(silent.request({ op: "snapshot" }), {
          code: "NATIVE_CLIENT_TIMEOUT",
        });
        assert.equal(transport.writes, 1);
        const client = createNativeUiClientV2({
          executable,
          projectRoot: process.cwd(),
        });
        try {
          await assert.rejects(
            client.request({ padding: "x".repeat(8 * 1024 * 1024) }),
            { code: "NATIVE_CLIENT_QUEUE_LIMIT" },
          );
          assert.equal(client.work.dispatchedRequests, 0);
        } finally {
          await closeAndCheck(client);
        }
        const oversized =
          " ".repeat(8 * 1024 * 1024 + 1) +
          "\n" +
          JSON.stringify({
            protocol: "native-ui-session/2",
            command: { op: "snapshot", session: "ui-session:x", revision: 0 },
          }) +
          "\n";
        const requestPath = join(out, "oversized-request.jsonl");
        writeFileSync(requestPath, oversized);
        artifacts.push(requestPath);
        const reply = command(
          "oversized-frame",
          executable,
          [],
          oversized,
        ).run.stdout.trim();
        assert.deepEqual(JSON.parse(reply), {
          ok: false,
          error: "NATIVE_UI_REQUEST_TOO_LARGE",
        });
        const cross = command(
          "wrong-protocol",
          executable,
          [],
          JSON.stringify({
            protocol: "native-ui-session/1",
            command: { op: "snapshot", session: "ui-session:x", revision: 0 },
          }) + "\n",
        );
        assert.deepEqual(JSON.parse(cross.run.stdout), {
          ok: false,
          error: "NATIVE_UI_PROTOCOL",
        });
        return {
          frameBytes: 8388608,
          queuedPlusActive: 16,
          oversizedSuffixDispatched: false,
          timeout: "INJECTED_SILENT_TRANSPORT_TERMINAL_NO_REPLAY",
          residency: emptyResidency,
        };
      },
    },
    {
      id: "original-real-v1-client-identities-and-assertions",
      run() {
        const run = command("legacy-client", process.execPath, [
          "scripts/check-r10-ui-client.ts",
        ]);
        const summary = JSON.parse(run.run.stdout.trim()) as {
          status: string;
          out: string;
        };
        assert.equal(summary.status, "PASS");
        const path = join(summary.out, "result.json");
        const result = readJson<{
          status: string;
          cases: string[];
          before: Record<string, string>;
          after: Record<string, string>;
          trials: unknown[];
        }>(path);
        assert.equal(result.status, "PASS");
        assert.deepEqual(result.before, result.after);
        assert.equal(result.cases.length, 6);
        assert.equal(result.trials.length, 3);
        artifacts.push(path);
        return { receipt: path, cases: result.cases, trials: result.trials };
      },
    },
  ],
  [
    ...new Set([
      ...Object.keys(dependencies.metafile!.inputs),
      ...readdirSync("crates/ui", { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name)),
      "scripts/engine/check-r16-ui-v2-layout.ts",
      "scripts/engine/check-r16-ui-session-v2.ts",
      "docs/testing/R16-UI-SESSION-CURRENT.json",
      process.argv[2]!,
      "scripts/check-r10-ui-client.ts",
      "Cargo.toml",
      "Cargo.lock",
      ".cargo/config.toml",
      "rust-toolchain.toml",
      "package.json",
      "package-lock.json",
      "docs/design/R16-DELIVERY-CONTRACT.json",
      "docs/design/R16-TARGET-SOURCE-SEMANTICS.json",
      "docs/design/R16-TARGET-SOURCE-SCHEMAS.json",
    ]),
  ],
  () => artifacts,
);
