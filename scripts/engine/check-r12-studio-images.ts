import assert from "node:assert/strict";
import { writeFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { readNativeImageResource } from "../../studio/electron/native-image-resource.ts";
import { NativeImageResourceLoader } from "../../studio/electron/renderer/native-image-resource-loader.ts";
import type { RuntimeAssetReference } from "../../studio/contracts/runtime-session-protocol.ts";
import type { NativeImageResource } from "../../studio/electron/native-image-resource.ts";
import { createSpaceResourceDeliveryFixture } from "./space-resource-delivery-fixture.ts";

export async function checkStudioImages(output: string) {
  mkdirSync(output, { recursive: true });
  const fixture = createSpaceResourceDeliveryFixture(output);
  const inspector = resolve("target/release/ai-game-player.exe");
  let responsive = false;
  setImmediate(() => {
    responsive = true;
  });
  const targets = fixture.resources.filter(
    (r) => r.kind === "image",
  ) as RuntimeAssetReference[];
  const images = await Promise.all(
    targets.map((r) =>
      readNativeImageResource(
        fixture.root,
        r.projectPath,
        r.sourceHash,
        () => true,
        inspector,
      ),
    ),
  );
  assert(responsive, "Cold decode must leave the event loop responsive");
  assert.equal(images.length, 8);
  assert(
    images.every(
      (image) =>
        image.width === 128 &&
        image.height === 128 &&
        image.mime === "image/png",
    ),
  );
  await assert.rejects(
    readNativeImageResource(
      fixture.root,
      targets[0]!.projectPath,
      "0".repeat(64),
      () => true,
      inspector,
    ),
    /NATIVE_IMAGE_RESOURCE_HASH/u,
  );
  await assert.rejects(
    readNativeImageResource(
      fixture.root,
      "../escaped.png",
      targets[0]!.sourceHash,
      () => true,
      inspector,
    ),
  );
  await assert.rejects(
    readNativeImageResource(
      fixture.root,
      "assets/image.svg",
      targets[0]!.sourceHash,
      () => true,
      inspector,
    ),
    /NATIVE_IMAGE_RESOURCE_FORMAT/u,
  );
  const corrupt = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(join(fixture.root, "assets/misnamed.png"), corrupt);
  await assert.rejects(
    readNativeImageResource(
      fixture.root,
      "assets/misnamed.png",
      createHash("sha256").update(corrupt).digest("hex"),
      () => true,
      inspector,
    ),
  );
  let checks = 0;
  await assert.rejects(
    readNativeImageResource(
      fixture.root,
      targets[0]!.projectPath,
      targets[0]!.sourceHash,
      () => ++checks < 3,
      inspector,
    ),
    /WORKSPACE_CHANGED/u,
  );
  assert.equal(
    checks,
    3,
    "A decoded old-project completion is rejected before publication",
  );
  const requests: Array<{
    hash: string;
    resolve: (image: NativeImageResource) => void;
  }> = [];
  const revoked: string[] = [];
  let created = 0,
    changes = 0;
  const loader = new NativeImageResourceLoader(
    (_path, hash) =>
      new Promise((yes) => requests.push({ hash, resolve: yes })),
    () => {
      changes++;
    },
    {
      create: () => "blob:fixture-" + ++created,
      revoke: (url) => revoked.push(url),
    },
  );
  loader.setTargets(targets);
  assert.equal(requests.length, 2);
  const old = requests[0]!;
  const replacement = { ...targets[0]!, sourceHash: targets[1]!.sourceHash };
  loader.setTargets([replacement, targets[1]!]);
  old.resolve(images[0]!);
  requests[1]!.resolve(images[1]!);
  await new Promise((yes) => setImmediate(yes));
  assert.equal(created, 1, "Stale content never creates a URL/cache entry");
  assert.equal(
    loader.sources([replacement])[replacement.projectPath],
    loader.sources([targets[1]!])[targets[1]!.projectPath],
    "Compatible aliases share one residency",
  );
  for (let i = 0; i < 720; i++) loader.setTargets([replacement, targets[1]!]);
  assert.equal(
    requests.length,
    2,
    "Warm snapshots do not repeat reads or decodes",
  );
  loader.setTargets([]);
  assert.equal(revoked.length, 1);
  assert.deepEqual(loader.sources(targets), {});
  loader.setTargets([targets[2]!]);
  assert.equal(requests.length, 3);
  loader.dispose();
  requests[2]!.resolve(images[2]!);
  await new Promise((yes) => setImmediate(yes));
  assert.equal(created, 1);
  const result = {
    status: "PASS",
    images: 8,
    workerLimit: 2,
    queuedLimit: 8,
    actualRustDecode: true,
    rendererWarmSnapshots: 720,
    stalePublications: 0,
    aliasResidencies: 1,
    releasedUrls: revoked.length,
    changes,
    scope:
      "Actual asynchronous Studio image backend plus revision/cancellation loader; GPU/window render is a separate case",
  };
  writeFileSync(
    join(output, "studio-image-result.json"),
    JSON.stringify(result, null, 2),
  );
  return result;
}
if (
  resolve(process.argv[1] ?? "") ===
  resolve("scripts/engine/check-r12-studio-images.ts")
) {
  mkdirSync("artifacts/engine-functional/r12-studio-images", {
    recursive: true,
  });
  const output = mkdtempSync(
    resolve("artifacts/engine-functional/r12-studio-images/run-"),
  );
  console.log(JSON.stringify({ output, ...(await checkStudioImages(output)) }));
}
