import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import {
  existsSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import contract from "../../docs/design/R12-SPACE-RESOURCE-CONTRACT.json" with { type: "json" };
import { prepareNativeProjectDefinition } from "../../studio/compiler/native-project-loader.ts";
import { NativeProjectSession } from "../../studio/workspace/project-session-service.ts";
import { NativeSessionHost } from "../../studio/workspace/session-host-service.ts";
import { StudioCommandRegistry } from "../../studio/workspace/studio-command-registry.ts";
import { StudioChangeSetService } from "../../studio/workspace/changesets/index.ts";
import type {
  StudioChangeSet,
  ChangeFilePage,
} from "../../studio/contracts/commands/changesets.ts";
import { workspaceFingerprint } from "../../studio/workspace/workspace-fingerprint.ts";
import { ProjectManager } from "../../studio/project/project-manager.ts";
import { runtimeReportView } from "../../studio/workspace/runtime-report-view.ts";
import {
  validNativeSpatialWorkDiagnostic,
  type NativeSpatialWorkDiagnostic,
} from "../../studio/runtime-host/native-spatial-work.ts";
import { handleRuntimeBrokerRequest } from "../../studio/electron/runtime-broker-http.ts";
import { nativeMcpClient } from "../r10/native-mcp-client.ts";
import { nativeRuntimeEvidenceSources } from "../r10/native-runtime-sources.ts";
import { createSpaceResourceDeliveryFixture } from "./space-resource-delivery-fixture.ts";
import { hashFile, runEngineGate } from "./evidence.ts";
import { checkStudioImageWindow } from "./studio-image-window.ts";

mkdirSync("artifacts/engine-functional/r12-integration", { recursive: true });
const scratch = mkdtempSync(
  resolve("artifacts/engine-functional/r12-integration/run-"),
);
const fixture = createSpaceResourceDeliveryFixture(scratch);
const runtime = resolve("target/release/game-runtime.exe");
const player = resolve("target/release/ai-game-player.exe");
const kernel = resolve("target/debug/kernelctl.exe");
const artifacts: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(scratch, name + ".json");
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
  artifacts.push(path);
  return value;
}
function walk(root: string) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
}
function normalize(value: unknown) {
  const { execution_revision: _revision, ...state } = value as Record<
    string,
    unknown
  >;
  return state;
}
type Trace = {
  spatialWork: NativeSpatialWorkDiagnostic;
  observation: unknown;
  traceId: string;
};

await runEngineGate(
  "R12",
  contract.identity,
  "P74-01",
  "INTEGRATION",
  [
    {
      id: "P74-01-C1",
      async run() {
        const states: unknown[] = [];
        for (const host of ["direct", "worker"]) {
          const session =
            host === "direct"
              ? await NativeProjectSession.open(fixture.root, runtime, {
                  render: true,
                  observeSdkSpatial: true,
                })
              : await NativeSessionHost.open(fixture.root, runtime, {
                  render: true,
                  observeSdkSpatial: true,
                });
          try {
            for (let first = 0; first < 600; first += 8) {
              const reply = await session.advance(
                fixture.frames.slice(first, first + 8),
              );
              assert.equal(reply.failure, null);
              assert.equal(reply.next_tick, first + 8);
              assert.equal(reply.spatial_work?.query_calls, (first + 8) * 3);
            }
            states.push(normalize(await session.checkpoint()));
            const snapshot = session.renderSnapshot(1, 1);
            assert(snapshot);
            const meshes = snapshot.payload.drawables.filter(
              (d) => d.primitive === "mesh3d",
            );
            assert.equal(meshes.length, 1024);
            assert.equal(
              new Set(meshes.map((d) => d.asset?.sourceHash)).size,
              4,
            );
            assert.equal(
              new Set(meshes.map((d) => d.texture?.sourceHash)).size,
              8,
            );
            raw(host + "-render", snapshot);
            if (host === 'direct') {
              const studio = await checkStudioImageWindow(join(scratch, 'studio-window'), fixture.root, snapshot);
              artifacts.push(...studio.artifacts);
              raw('studio-window-build-inputs', studio.sources);
            }
          } finally {
            await session.close();
          }
        }
        await NativeSessionHost.shutdownIdleWorkers();
        const request = join(scratch, "player-request.json");
        writeFileSync(
          request,
          JSON.stringify({
            ticks: 600,
            inputs: fixture.frames.flatMap((f, tick) =>
              f.map((i) => ({ tick, action: i.action, value: i.value })),
            ),
          }),
        );
        const observation = join(scratch, "player-observation.json");
        const run = spawnSync(
          player,
          [
            "--package",
            fixture.packagePath,
            "--observe-runtime",
            observation,
            "--request",
            request,
          ],
          {
            encoding: "utf8",
            windowsHide: true,
            timeout: 45000,
            maxBuffer: 8 * 1024 * 1024,
          },
        );
        raw("player-command", {
          command: [
            player,
            "--package",
            fixture.packagePath,
            "--observe-runtime",
            observation,
            "--request",
            request,
          ],
          exit: run.status,
          stdout: run.stdout,
          stderr: run.stderr,
        });
        assert.equal(run.status, 0, run.stderr);
        artifacts.push(request, observation);
        const observed = JSON.parse(readFileSync(observation, "utf8"));
        assert.equal(observed.status, "completed");
        assert.equal(observed.tick, 600);
        assert.equal(observed.work.moduleCompilations, 1);
        states.push(normalize(observed.checkpoint));
        assert.deepEqual(states[1], states[0]);
        assert.deepEqual(states[2], states[0]);
          const aliasOutput = join(scratch, 'content-alias');
          mkdirSync(aliasOutput);
          const aliasFixture = createSpaceResourceDeliveryFixture(aliasOutput);
          const image = aliasFixture.resources.find(r => r.id === 'fixture:texture-0')!;
          const alias = { ...image, id: 'fixture:texture-alias', projectPath: 'assets/texture-alias.png' };
          copyFileSync(join(aliasFixture.root, image.projectPath), join(aliasFixture.root, alias.projectPath));
          const catalogPath = join(aliasFixture.root, 'assets/resources.json');
          const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
          catalog.resources.push(alias); writeFileSync(catalogPath, JSON.stringify(catalog));
          const scenePath = join(aliasFixture.root, 'scenes/main.game.json');
          const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
          scene.objects[0].components.find((c: { type: string }) => c.type === 'render:material').data.texture = alias.id;
          writeFileSync(scenePath, JSON.stringify(scene));
          const aliased = await NativeProjectSession.open(aliasFixture.root, runtime, { render: true });
          try {
            const view = aliased.renderSnapshot(1, 1); assert(view);
            const studio = await checkStudioImageWindow(join(aliasOutput, 'studio-window'), aliasFixture.root, view);
            artifacts.push(...studio.artifacts, ...aliasFixture.files, join(aliasFixture.root, alias.projectPath));
            assert.equal(studio.result.warm.imageUploads, 9, 'White texture plus eight compatible content residencies; alias paths must not duplicate GPU uploads');
          } finally { await aliased.close(); }
        return raw("host-equality", {
          states,
          objects: 1024,
          ticks: 600,
          inputs: 120,
          meshes: 4,
          images: 8,
          windowPerformance: "SEPARATE_WINDOW_RECEIPT_REQUIRED",
        });
      },
    },
    {
      id: "P74-01-C2",
      async run() {
        const output = join(scratch, "authoring");
        mkdirSync(output);
        const authored = createSpaceResourceDeliveryFixture(output);
        const registry = new StudioCommandRegistry({
          projectRoot: authored.root,
          kernelCliPath: kernel,
        });
        const changes = new StudioChangeSetService({
          projectRoot: authored.root,
          kernelCliPath: kernel,
          registry,
        });
        const mcp = nativeMcpClient(authored.root);
        const scene = "scenes/main.game.json",
          scenePath = join(authored.root, scene);
        const source = () => readFileSync(scenePath, "utf8");
        const operation = (texture: string) => ({
          command: "scene.component.update",
          input: {
            scene,
            objectId: "fixture:object-0000",
            componentId: "instance:material",
            data: { texture },
          },
        });
        try {
          const before = source(),
            fingerprint = workspaceFingerprint(authored.root);
          const op = operation("fixture:texture-1");
          registry.execute(op.command, op.input);
          const human = source();
          assert.notEqual(human, before);
          registry.execute("history.undo");
          assert.equal(source(), before);
          assert.equal(workspaceFingerprint(authored.root), fingerprint);
          const proposal = await mcp.call<StudioChangeSet>("change.propose", {
            summary: "Change a declared image resource by stable semantic ID",
            operations: [op],
          });
          assert.equal(source(), before);
          const reviewed = await mcp.call<StudioChangeSet>("change.read", {
            id: proposal.id,
          });
          let reviewedBytes = "";
          let offset: number | null = 0;
          let pages = 0;
          while (offset !== null) {
            const page: ChangeFilePage = await mcp.call("change.read_file", {
              id: proposal.id,
              proposalHash: proposal.proposalHash,
              path: scene,
              side: "after",
              offset,
              limit: 32768,
            });
            assert.equal(page.offset, offset);
            assert(page.exists);
            reviewedBytes += page.text;
            offset = page.nextOffset;
            pages++;
          }
          assert(
            pages > 1,
            "The full 1,024-object document must be reviewed through bounded pages",
          );
          assert.equal(reviewedBytes, human);
          assert.throws(() => changes.apply(proposal.id), {
            code: "CHANGESET_APPROVAL_REQUIRED",
          });
          const wrong = await mcp.call<{ code: string }>(
            "change.apply",
            { id: proposal.id, proposalHash: "0".repeat(64) },
            true,
          );
          assert.equal(wrong.code, "CHANGESET_PROPOSAL_CHANGED");
          assert.equal(source(), before);
          // Approval belongs to this isolated test host and this exact reviewed proposal.
          const approved = changes.approve(proposal.id);
          assert(approved.approval);
          assert.deepEqual(
            approved.files.map(({ path, beforeHash, afterHash }) => ({
              path,
              beforeHash,
              afterHash,
            })),
            reviewed.files.map(({ path, beforeHash, afterHash }) => ({
              path,
              beforeHash,
              afterHash,
            })),
          );
          const applied = await mcp.call<StudioChangeSet>("change.apply", {
            id: proposal.id,
            proposalHash: proposal.proposalHash,
          });
          assert.equal(applied.status, "applied");
          assert.equal(source(), human);
          assert(applied.transactionId);
          for (const file of approved.files)
            assert.equal(
              hashFile(join(authored.root, file.path)),
              file.afterHash,
            );
          const session = await NativeProjectSession.open(
            authored.root,
            runtime,
            { render: true },
          );
          try {
            const draw = session
              .renderSnapshot(1, 1)
              ?.payload.drawables.find(
                (d) =>
                  d.objectId === "fixture:object-0000" &&
                  d.primitive === "mesh3d",
              );
            assert.equal(draw?.texture?.id, "fixture:texture-1");
          } finally {
            await session.close();
          }
          const stale = await mcp.call<StudioChangeSet>("change.propose", {
            summary: "Stale semantic image change",
            operations: [operation("fixture:texture-2")],
          });
          changes.approve(stale.id);
          const newer = operation("fixture:texture-3");
          registry.execute(newer.command, newer.input);
          const newerBytes = source(),
            newerFingerprint = workspaceFingerprint(authored.root);
          const conflict = await mcp.call<{ code: string }>(
            "change.apply",
            { id: stale.id, proposalHash: stale.proposalHash },
            true,
          );
          assert.equal(conflict.code, "CHANGESET_BASE_CHANGED");
          assert.equal(source(), newerBytes);
          assert.equal(workspaceFingerprint(authored.root), newerFingerprint);
          const rejected = await mcp.call<StudioChangeSet>("change.propose", {
            summary: "Owner rejects this resource change",
            operations: [operation("fixture:texture-4")],
          });
          changes.reject(rejected.id);
          assert.equal(source(), newerBytes);
          const audit = readFileSync(
            join(authored.root, ".aigame/audit.jsonl"),
            "utf8",
          );
          assert.match(audit, /changeset.apply/u);
          assert.match(audit, /changeset.reject/u);
          artifacts.push(scenePath, join(authored.root, ".aigame/audit.jsonl"));
          return raw("resource-authoring-transactions", {
            proposal,
            applied,
            wrong,
            conflict,
            rejected: changes.read(rejected.id),
            beforeHash: hashFile(join(authored.root, "player-package.json")),
            scope:
              "Shared human commands and actual MCP proposal/approval/audit; no model-driven journey claim",
          });
        } finally {
          await mcp.close();
          registry.dispose();
        }
      },
    },
    {
      id: "P74-01-C3",
      async run() {
        const output = join(scratch, "reopen");
        mkdirSync(output);
        const reopened = createSpaceResourceDeliveryFixture(output);
        const rules = join(reopened.root, "AGENTS.md");
        const local =
          readFileSync(rules, "utf8") +
          "\nLocal owner rule: preserve semantic resource IDs.\n";
        writeFileSync(rules, local);
        const manager = new ProjectManager({
          templateRoot: resolve("templates"),
          storageDirectory: join(output, "manager"),
          engineVersion: "0.4.0-preview.1",
        });
        manager.openProject(reopened.root);
        manager.closeProject();
        assert.equal(readFileSync(rules, "utf8"), local);
        assert.equal(
          hashFile(join(reopened.root, "scripts/game-sdk.d.ts")),
          hashFile("sdk/game-sdk/game-sdk.d.ts"),
        );
        let references = 0;
        for (const path of walk(join(reopened.root, ".agents/skills")).filter(
          (p) => p.endsWith("SKILL.md"),
        )) {
          for (const match of readFileSync(path, "utf8").matchAll(
            /\]\((references\/[^)#]+)(?:#[^)]*)?\)/gu,
          )) {
            assert(existsSync(resolve(dirname(path), match[1]!)));
            references++;
          }
        }
        assert(references > 0);
        const installed = join(
          reopened.root,
          ".agents/skills/author-scene/references/native-scene-contracts.md",
        );
        assert.equal(
          hashFile(installed),
          hashFile(
            "templates/base/files/.agents/skills/author-scene/references/native-scene-contracts.md",
          ),
        );
        const original = prepareNativeProjectDefinition(reopened.root).command
          .project_revision;
        const old = await NativeProjectSession.open(reopened.root, runtime, {
          render: true,
        });
        const texture = reopened.resources.find(
          (r) => r.id === "fixture:texture-0",
        )!;
        const target = join(reopened.root, texture.projectPath);
        writeFileSync(
          target,
          readFileSync(join(reopened.root, "assets/texture-1.png")),
        );
        const catalogPath = join(reopened.root, "assets/resources.json");
        const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
        catalog.resources.find(
          (r: { id: string }) => r.id === texture.id,
        ).sourceHash = hashFile(target);
        writeFileSync(catalogPath, JSON.stringify(catalog));
        const changed = prepareNativeProjectDefinition(reopened.root).command
          .project_revision;
        assert.notEqual(changed, original);
        try {
          assert.equal(
            old
              .renderSnapshot(1, 1)
              ?.payload.drawables.find(
                (d) =>
                  d.objectId === "fixture:object-0000" &&
                  d.primitive === "mesh3d",
              )?.texture?.sourceHash,
            texture.sourceHash,
          );
        } finally {
          await old.close();
        }
        const fresh = await NativeProjectSession.open(reopened.root, runtime, {
          render: true,
        });
        try {
          assert.equal(
            fresh
              .renderSnapshot(1, 1)
              ?.payload.drawables.find(
                (d) =>
                  d.objectId === "fixture:object-0000" &&
                  d.primitive === "mesh3d",
              )?.texture?.sourceHash,
            hashFile(target),
          );
        } finally {
          await fresh.close();
        }
        artifacts.push(target, catalogPath, rules, installed);
        return raw("resource-reopen-invalidation", {
          original,
          changed,
          references,
          localRulesHash: hashFile(rules),
          sdkHash: hashFile(join(reopened.root, "scripts/game-sdk.d.ts")),
          recovery:
            "Explicit close/reopen replaces session DTO revision; GPU pending completion/generation fencing is verified separately in P73-02",
          hotReload: "NOT_CLAIMED",
        });
      },
    },
    {
      id: "P74-01-C4",
      async run() {
        const owner = new StudioCommandRegistry({
          projectRoot: fixture.root,
          kernelCliPath: kernel,
          worldRuntimePath: runtime,
        });
        const token = randomUUID();
        const server = createServer((req, res) => {
          void handleRuntimeBrokerRequest(
            { token, activeRoot: () => fixture.root, owner: () => owner },
            req,
            res,
          );
        });
        await new Promise<void>((yes) => server.listen(0, "127.0.0.1", yes));
        const address = server.address();
        assert(address && typeof address !== "string");
        const mcp = nativeMcpClient(fixture.root, {
          url: `http://127.0.0.1:${address.port}/v1/asset-tools`,
          token,
        });
        const records: unknown[] = [];
        try {
          const tools = await mcp.listTools();
          assert.match(
            tools.tools.find((t) => t.name === "runtime.read_trace")!
              .description,
            /spatialWork/u,
          );
          const stopped = await mcp.call<Trace>("runtime.read_trace", {
            section: "summary",
          });
          assert.equal(stopped.spatialWork.status, "NO_SESSION");
          await owner.executeNativeLive("runtime.run", {
            ticks: 1,
            continuous: false,
          });
          await mcp.call("runtime.input", {
            action: "fixture:action",
            value: 1,
          });
          await mcp.call("runtime.step_tick", {});
          const query = {
            components: [
              {
                object: "fixture:object-0960",
                component: "instance:transform3d",
              },
            ],
          };
          const remote = await mcp.call<Trace>("runtime.read_trace", query);
          const human = (await owner.executeNativeLive(
            "runtime.read_trace",
            query,
          )) as Trace;
          assert.deepEqual(remote.observation, human.observation);
          assert.deepEqual(remote.spatialWork, human.spatialWork);
          assert(validNativeSpatialWorkDiagnostic(remote.spatialWork));
          assert.equal(remote.spatialWork.status, "OBSERVED");
          if (remote.spatialWork.status === "OBSERVED") {
            assert.equal(remote.spatialWork.sample.sampledTick, 2);
            assert.equal(remote.spatialWork.sample.counters.query_calls, 6);
            assert.equal(
              remote.spatialWork.sample.counters.index2d_updates,
              1024 + 128,
            );
            assert.equal(
              remote.spatialWork.sample.counters.index3d_updates,
              1024 + 128,
            );
            assert(
              remote.spatialWork.sample.counters.max_query_visited_nodes <= 512,
            );
            assert(
              remote.spatialWork.sample.counters.max_query_tested_leaves <= 128,
            );
            const bad = structuredClone(human);
            if (bad.spatialWork.status === "OBSERVED")
              bad.spatialWork.sample.counters.query_calls = -1;
            assert.throws(() => runtimeReportView(bad), {
              code: "RUNTIME_TRACE_DIAGNOSTIC_INVALID",
            });
          }
          records.push(stopped, remote);
          await mcp.call("runtime.step_tick", {});
          const stale = await mcp.call<{ code: string }>(
            "runtime.read_trace",
            { section: "summary", expectedTraceId: remote.traceId },
            true,
          );
          assert.equal(stale.code, "RUNTIME_TRACE_CHANGED");
          records.push(stale);
          await mcp.call("runtime.stop", {});
          const final = await mcp.call<Trace>("runtime.read_trace", {
            section: "summary",
          });
          assert.equal(final.spatialWork.status, "NO_SESSION");
          records.push(final);
          return raw("live-human-mcp-spatial-work", {
            records,
            sharedOwner: true,
            qualification: "NOT_EVALUATED",
            window:
              "Required separately; this case does not substitute headless diagnostics for window performance",
          });
        } finally {
          await mcp.close();
          await owner.executeAsync("runtime.stop");
          owner.dispose();
          await NativeSessionHost.shutdownIdleWorkers();
          await new Promise<void>((yes, no) =>
            server.close((error) => (error ? no(error) : yes())),
          );
        }
      },
    },
  ],
  [
    "docs/design/R12-SPACE-RESOURCE-CONTRACT.json",
    "docs/testing/R12-CURRENT-VIEWPORT-REVALIDATION-CONTRACT.json",
    "docs/testing/R12-CURRENT-VIEWPORT-TEXTURE-OBSERVATION-ADDENDUM.json",
    "docs/testing/R12-CURRENT-VIEWPORT-AUXILIARY-WHITE-OBSERVATION-ADDENDUM.json",
    "scripts/engine/check-p74-integration.ts",
    "scripts/engine/space-resource-delivery-fixture.ts",
    "scripts/engine/space-resource-fixture.ts",
    "scripts/engine/evidence.ts",
    "scripts/engine/studio-image-window.ts",
    "package-lock.json",
    "scripts/r10/native-mcp-client.ts",
    runtime,
    player,
    kernel,
    resolve("target/debug/game-runtime.exe"),
    resolve("target/debug/ai-game-player.exe"),
    ...nativeRuntimeEvidenceSources(),
    ...fixture.files,
    ...["studio", "schemas", "templates", "crates/player/src"].flatMap(walk),
  ],
  () => artifacts,
);
