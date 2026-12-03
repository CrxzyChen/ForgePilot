import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { nativeBuiltinComponents } from "../../studio/compiler/native-project-contract.ts";
import { ProjectManager } from "../../studio/project/project-manager.ts";
import { NativeStudioRuntime } from "../../studio/workspace/runtime-control-service.ts";
import { NativeUiSessionOwnerV2 } from "../../studio/runtime-host/native-ui-session-owner-v2.ts";
import { NativeUiSessionOwner } from "../../studio/runtime-host/native-ui-session-owner.ts";
import { createNativeAccessFixture } from "../r10/native-access-fixture.ts";
const ui2 = process.argv.includes("--ui2");
const base = resolve("artifacts/engine-product/N01");
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, ui2 ? "ui2-dispatch-" : "ui-dispatch-"));
const sources = [
  "scripts/engine-product/check-studio-ui-dispatch.ts",
  "docs/development/contracts/N01-STUDIO-UI-DISPATCH.md",
  "studio/workspace/runtime-control-service.ts",
  "studio/workspace/workspace-types.ts",
  "studio/runtime-host/native-ui-session-owner.ts",
  "studio/runtime-host/native-ui-session-owner-v2.ts",
  "studio/presentation/native-ui-state-bridge.ts",
  "target/debug/game-runtime.exe",
  ui2 ? "target/debug/ui-runtime-v2.exe" : "target/debug/ui-runtime.exe",
  ...(ui2 ? ["third-party/ai-game-sans-sc/AIGameSansSC.ttf"] : []),
];
const fingerprint = () =>
  Object.fromEntries(
    sources.map((p) => [
      p,
      createHash("sha256").update(readFileSync(p)).digest("hex"),
    ]),
  );
const hashes = fingerprint();
const manager = new ProjectManager({
  templateRoot: resolve("templates"),
  storageDirectory: join(output, "settings"),
  engineVersion: "test",
});
const { root } = manager.createProject({
  parentDirectory: output,
  directoryName: "project",
  name: "Committed UI state",
  preset: "empty-2d",
  initializeGit: false,
});
manager.closeProject();
createNativeAccessFixture(root);
const read = (path: string) =>
  JSON.parse(readFileSync(join(root, path), "utf8"));
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value) + "\n");
const key = { object: "fixture:object-0", component: "instance:ui" };
const scene = read("scenes/main.game.json");
scene.objects[0].components.push({
  id: key.component,
  type: "ui:state",
  enabled: true,
  data: {
    schemaVersion: "native-ui-state/1",
    text: "initial",
    visible: true,
    enabled: true,
  },
});
put("scenes/main.game.json", scene);
const manifest = read("scripts/runtime.json");
if (ui2) {
  manifest.version = "game-project/10";
  manifest.rendering = { version: "native-scene-render/1" };
  manifest.builtin_components.push("render:camera2d");
  const camera = nativeBuiltinComponents(
    ["render:camera2d"],
    "game-project/10",
  )[0]!;
  scene.objects.push({
    id: "fixture:camera",
    name: "Camera",
    enabled: true,
    parentId: null,
    order: 512,
    components: [
      {
        id: "instance:camera",
        type: camera.type,
        enabled: true,
        data: Object.fromEntries(
          camera.fields.map((f) => [f.name, structuredClone(f.default)]),
        ),
      },
    ],
  });
  put("scenes/main.game.json", scene);
}
manifest.ui = {
  version: ui2 ? "native-ui-catalog/5" : "native-ui-catalog/4",
  source: "ui-catalog.json",
};
manifest.systems[0].writable.push(key);
put("scripts/runtime.json", manifest);
put("ui-catalog.json", {
  version: ui2 ? "native-ui-catalog/5" : "native-ui-catalog/4",
  entry: "ui:main",
  documents: [
    {
      id: "ui:main",
      source: "menu.ui.json",
      bindings: [],
      stateBindings: [{ node: "label", key, maxTextBytes: 32 }],
    },
  ],
});
put("menu.ui.json", {
  version: ui2 ? "native-ui-document/2" : "native-ui-document/1",
  ...(ui2
    ? {
        font: {
          face: "font:noto-sans-sc",
          missingFace: "reject",
          missingGlyph: "replacement",
        },
      }
    : {}),
  nodes: [
    {
      id: "label",
      parent: null,
      kind: "label",
      anchors_min: [0, 0],
      anchors_max: [0, 0],
      offsets: [0, 0, 100, 40],
      visible: true,
      enabled: true,
      clip_children: false,
      text: "initial",
      ...(ui2
        ? {
            text_style: { size: 16, align: "left" },
            image: null,
            fixed_list: null,
          }
        : {}),
    },
  ],
});
writeFileSync(
  join(root, "scripts/work.ts"),
  "export const update={onFixedUpdate(ctx){ctx.writeField('fixture:object-0','instance:ui','/text',String(ctx.tick))}};\n",
);
const runtime = new NativeStudioRuntime(
  root,
  resolve("target/debug/game-runtime.exe"),
  () => {},
  undefined,
  ui2
    ? {
        imageInspectorExecutable: resolve("target/debug/ai-game-player.exe"),
        uiFontPath: resolve("third-party/ai-game-sans-sc/AIGameSansSC.ttf"),
      }
    : undefined,
);
const checks: string[] = [];
const original = Object.getOwnPropertyDescriptor(
  NativeUiSessionOwner.prototype,
  "patchDocument",
)!.value as NativeUiSessionOwner["patchDocument"];
const originalV2 = Object.getOwnPropertyDescriptor(
  NativeUiSessionOwnerV2.prototype,
  "request",
)!.value as NativeUiSessionOwnerV2["request"];
let release = () => {},
  entered = 0,
  rejectNext = false;
let gate: Promise<void> | undefined;
const calls: string[] = [];
async function beforePatch(text: string) {
  calls.push(text);
  entered++;
  if (gate) {
    const held = gate;
    gate = undefined;
    await held;
  }
  if (rejectNext) {
    rejectNext = false;
    throw Error("Injected UI consumer failure");
  }
}
NativeUiSessionOwner.prototype.patchDocument = async function (token, patches) {
  await beforePatch(patches[0]?.fields.text ?? "");
  return original.call(this, token, patches);
};
NativeUiSessionOwnerV2.prototype.request = async function (token, command) {
  if (command.op === "patch_document")
    await beforePatch(command.patches[0]?.text ?? "");
  return originalV2.call(this, token, command);
};
async function until(predicate: () => boolean) {
  for (let n = 0; n < 200; n++) {
    if (predicate()) return;
    await delay(5);
  }
  throw Error("UI state did not settle: " + JSON.stringify(runtime.summary()));
}
async function step() {
  await Promise.race([
    runtime.execute("runtime.step_tick", {}),
    delay(1500).then(() => {
      throw Error("Simulation waited for UI publication");
    }),
  ]);
}
try {
  await runtime.execute("runtime.start", { ticks: 1, continuous: false });
  let ui = await runtime.openUiDocument("ui:main", [1280, 720]);
  const text = async () =>
    (
      (ui2
        ? await runtime.ui2Command(ui.token, { op: "observe", ids: ["label"] })
        : await runtime.uiSnapshot(ui.token)
      ).nodes as {
        id: string;
        text: string;
      }[]
    ).find((n) => n.id === "label")!.text;
  assert.equal(await text(), "0");
  calls.length = 0;
  gate = new Promise((done) => {
    release = done;
  });
  const beforeEntered = entered;
  await step();
  assert.equal(entered, beforeEntered + 1);
  assert.equal(runtime.summary().uiStateDelivery?.status, "PENDING");
  const before = runtime.summary();
  await runtime.execute("runtime.advance_ticks", {
    ticks: 8,
    sessionId: before.sessionId,
    generation: before.generation,
    expectedTick: before.tick,
  });
  assert.equal(runtime.summary().tick, 10);
  assert.equal(entered, beforeEntered + 1, "No per-Tick publication queue");
  assert.equal(
    await text(),
    "0",
    "Blocked consumer has not applied the new state",
  );
  checks.push("blocked-real-ui-port-does-not-hold-authoritative-ticks");
  release();
  await until(() => runtime.summary().uiStateDelivery?.status === "IDLE");
  assert.equal(await text(), "9");
  assert.deepEqual(calls, ["1", "9"]);
  checks.push("bounded-coalescing-and-final-state-flush-while-paused");
  rejectNext = true;
  await step();
  await until(() => runtime.summary().uiStateDelivery?.status === "FAILED");
  assert.equal(runtime.summary().status, "paused");
  const failedTick = runtime.summary().tick;
  await step();
  assert.equal(runtime.summary().tick, failedTick + 1);
  await runtime.closeUi(ui.token);
  ui = await runtime.openUiDocument("ui:main", [1280, 720]);
  assert.equal(await text(), String(runtime.summary().tick - 1));
  assert.equal(runtime.summary().uiStateDelivery?.status, "IDLE");
  checks.push("ui-failure-is-observable-and-reopen-restores-current-world");
  gate = new Promise((done) => {
    release = done;
  });
  await step();
  await runtime.closeUi(ui.token);
  ui = await runtime.openUiDocument("ui:main", [1280, 720]);
  const reopened = ui.token;
  release();
  await delay(25);
  await step();
  await until(() => runtime.summary().uiStateDelivery?.status === "IDLE");
  assert.equal(ui.token, reopened);
  assert.equal(await text(), String(runtime.summary().tick - 1));
  checks.push("late-old-token-cannot-fail-or-overwrite-reopened-ui");
  await runtime.closeUi(ui.token);
  gate = new Promise((done) => {
    release = done;
  });
  const initialEntered = entered;
  const opening = runtime.openUiDocument("ui:main", [1280, 720]);
  await until(() => entered === initialEntered + 1);
  await step();
  assert.equal(
    entered,
    initialEntered + 1,
    "Initial publication owns the baseline",
  );
  release();
  ui = await opening;
  await until(() => runtime.summary().uiStateDelivery?.status === "IDLE");
  assert.equal(await text(), String(runtime.summary().tick - 1));
  checks.push("initial-baseline-and-concurrent-commit-stay-ordered");
  gate = new Promise((done) => {
    release = done;
  });
  await step();
  await Promise.race([
    runtime.stop(),
    delay(1500).then(() => {
      throw Error("Stop waited for obsolete UI consumer");
    }),
  ]);
  assert.equal(runtime.summary().status, "stopped");
  release();
  await delay(25);
  assert.equal(runtime.summary().status, "stopped");
  assert.equal(runtime.summary().uiStateDelivery?.status, "IDLE");
  checks.push("stop-retires-ui-without-waiting-for-stale-publication");
  assert.deepEqual(fingerprint(), hashes);
  writeFileSync(
    join(output, "result.json"),
    JSON.stringify(
      {
        status: "PASS",
        checks,
        failures: [],
        skips: [],
        hashes,
        scope: `Actual native world and ${ui2 ? "UI2" : "UI1"} kernel with controlled UI port hold; not window/performance qualification`,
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
  release();
  NativeUiSessionOwner.prototype.patchDocument = original;
  NativeUiSessionOwnerV2.prototype.request = originalV2;
  await runtime.stop();
}
