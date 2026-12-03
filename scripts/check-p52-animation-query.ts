import type { AnimationQueryCommand } from '../studio/contracts/commands/animation-queries.ts';
import type { AnimationCommandInputs } from '../studio/contracts/commands/animation-inputs.generated.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { startAnimationQuery } from '../studio/animation/animation-query-client.ts';
import { verifyModelQueryReceipt } from '../studio/model/model-query-receipt.ts';
import { ModelImportPreviewRequests } from '../studio/electron/model-import-preview-requests.ts';
const output = mkdtempSync(resolve('artifacts/p52-animation-query-'));
const base = JSON.parse(readFileSync(process.argv[2], 'utf8')).root;
const root = join(output, 'project');
cpSync(base, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((x) => x === '.git' || x === '.aigame'),
});
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const resourcePath = 'animations/lod/strip.bone-lod.json',
  resource = registry.readText(resourcePath),
  recipe = JSON.parse(resource.source);
const compressionInput: AnimationCommandInputs['animation.compress.preview'] = {
  path: recipe.inspection.path,
  expectedSourceHash: recipe.inspection.expectedSourceHash,
  translationError: 0.001,
  rotationErrorRadians: 0.001,
  scaleError: 0.001,
  sampleStepTicks: 0.25,
};
const commands: [AnimationQueryCommand, Record<string, unknown>][] = [
  ['animation.compress.preview', compressionInput],
  ['animation.bone_lod.inspect', recipe.inspection],
  [
    'animation.bone_lod.preview',
    {
      resourcePath: 'animations/lod/new.bone-lod.json',
      expectedResourceHash: null,
      id: 'bone-lod:worker',
      inspection: recipe.inspection,
    },
  ],
  [
    'animation.bone_lod.read',
    { resourcePath, expectedResourceHash: resource.hash },
  ],
];
const weightFile = registry.readText(recipe.inspection.path);
const weightSkin = JSON.parse(weightFile.source).skins[0];
const keySource = JSON.parse(weightFile.source),
  keyClip = keySource.clips[0],
  keyTrack = keyClip.tracks[0];
commands.push(
  [
    'animation.events.preview',
    {
      path: weightFile.path,
      expectedSourceHash: weightFile.hash,
      eventPath: 'animations/events/background.events.json',
      expectedEventHash: null,
      events: {
        schemaVersion: '1.0.0',
        id: 'animation-event-set:background',
        markers: [
          {
            id: 'animation-event:step',
            clipId: keyClip.id,
            tick: 1,
            payload: { sound: 'footstep' },
          },
        ],
      },
    },
  ],
  [
    'animation.sockets.preview',
    {
      path: weightFile.path,
      expectedSourceHash: weightFile.hash,
      socketPath: 'animations/sockets/background.sockets.json',
      expectedSocketHash: null,
      sockets: {
        schemaVersion: '1.0.0',
        id: 'socket-set:background',
        sockets: [
          {
            id: 'socket:hand',
            skeletonId: keySource.skeletons[0].id,
            boneId: keySource.skeletons[0].bones[0].id,
            offset: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0.1, 0, 1],
          },
        ],
      },
    },
  ],
);
commands.push(
  [
    'animation.preview',
    {
      path: weightFile.path,
      expectedSourceHash: weightFile.hash,
      source: keySource,
    },
  ],
  [
    'animation.keys.preview',
    {
      path: weightFile.path,
      expectedSourceHash: weightFile.hash,
      clipId: keyClip.id,
      trackId: keyTrack.id,
      edit: {
        kind: 'key.upsert',
        key: {
          ...keyTrack.keys[0],
          value: keyTrack.keys[0].value.map((v: number, i: number) =>
            i === 0 ? v + 0.1 : v,
          ),
        },
      },
    },
  ],
  [
    'animation.clip.trim_preview',
    {
      path: weightFile.path,
      expectedSourceHash: weightFile.hash,
      clipId: keyClip.id,
      startTick: 1,
      endTick: keyClip.durationTicks - 1,
      rotationToleranceRadians: 0.001,
    },
  ],
);
commands.push([
  'animation.skeleton.references',
  {
    path: weightFile.path,
    expectedSourceHash: weightFile.hash,
    ids: [weightSkin.bindings[0].boneId],
  },
]);
const deletionSource = JSON.parse(weightFile.source);
deletionSource.skeletons.push({
  id: 'skeleton:unused',
  bones: [
    {
      id: 'bone:unused',
      parentId: null,
      pose: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
});
const deletionText = JSON.stringify(deletionSource),
  deletionPath = 'animations/deletion.animation.json';
writeFileSync(join(root, deletionPath), deletionText);
const deletionInput = {
  path: deletionPath,
  expectedSourceHash: createHash('sha256').update(deletionText).digest('hex'),
  edits: [{ kind: 'skeleton.remove', skeletonId: 'skeleton:unused' }],
};
commands.push(['animation.skeleton.edit_preview', deletionInput]);
commands.push([
  'animation.skeleton.edit_preview',
  {
    path: weightFile.path,
    expectedSourceHash: weightFile.hash,
    edits: [{ kind: 'skin.rebind', skinId: weightSkin.id }],
  },
]);
commands.push(
  [
    'animation.weights.auto_preview',
    {
      path: weightFile.path,
      expectedSourceHash: weightFile.hash,
      skinId: weightSkin.id,
      vertexIds: weightSkin.vertices.map(
        (v: { vertexId: string }) => v.vertexId,
      ),
      boneIds: weightSkin.bindings.map((b: { boneId: string }) => b.boneId),
      maxInfluences: 4,
      distanceFloor: 0.01,
    },
  ],
  [
    'animation.weights.mirror_pairs',
    {
      path: weightFile.path,
      expectedSourceHash: weightFile.hash,
      skinId: weightSkin.id,
      axis: 'x',
      offset: 0,
      tolerance: 0.001,
      direction: 'positive-to-negative',
    },
  ],
  [
    'animation.weights.edit_preview',
    {
      path: weightFile.path,
      expectedSourceHash: weightFile.hash,
      skinId: weightSkin.id,
      edits: [
        {
          kind: 'weights.normalize',
          vertexIds: weightSkin.vertices.map(
            (v: { vertexId: string }) => v.vertexId,
          ),
          maxInfluences: 4,
        },
      ],
    },
  ],
  [
    'animation.weights.brush_preview',
    {
      path: weightFile.path,
      expectedSourceHash: weightFile.hash,
      skinId: weightSkin.id,
      vertexIds: weightSkin.vertices.map(
        (v: { vertexId: string }) => v.vertexId,
      ),
      boneId: weightSkin.bindings[0].boneId,
      fallbackBoneId: weightSkin.bindings[1].boneId,
      targetWeight: 0.5,
      strength: 0.5,
      hardness: 0.5,
      radius: 10,
      maxInfluences: 4,
      centers: [[0, 0, 0]],
    },
  ],
);
let heartbeat = 0;
const timer = setInterval(() => heartbeat++, 10),
  stages: string[] = [];
try {
  for (const [command, input] of commands) {
    const sync = registry.execute(command, input).data;
    const asyncResult = await registry.executeAsync(command, input, {
      onObservationProgress: (p) => stages.push(p),
    });
    assert.deepEqual(asyncResult.data, sync);
    assert.equal(asyncResult.changed, false);
  }
  assert(
    heartbeat > 10,
    'Main event loop must continue during real worker computation',
  );
  writeFileSync(
    join(root, 'scenes/reference-probe.json'),
    JSON.stringify({ reference: 'bone:unused' }),
  );
  await assert.rejects(
    registry.executeAsync('animation.skeleton.edit_preview', deletionInput),
    /referenced|引用|IN_USE/i,
  );
  const controller = new AbortController();
  await assert.rejects(
    registry.executeAsync(commands[0][0], commands[0][1], {
      signal: controller.signal,
      onObservationProgress: () => controller.abort(),
    }),
    /cancel|abort/i,
  );
  await assert.rejects(
    registry.executeAsync(commands[0][0], commands[0][1], {
      onObservationProgress: () => {
        throw Error('fixture progress consumer failed');
      },
    }),
    /fixture progress consumer failed/,
  );
  const input = {
    kind: 'animation-query' as const,
    requestId: randomUUID(),
    projectRoot: root,
    command: commands[0][0],
    input: commands[0][1],
  };
  const a = startAnimationQuery(input),
    b = startAnimationQuery({ ...input, requestId: randomUUID() });
  const queued = startAnimationQuery({ ...input, requestId: randomUUID() });
  const cancelled = Promise.allSettled([a.result, b.result]);
  a.cancel();
  b.cancel();
  assert((await cancelled).every((r) => r.status === 'rejected'));
  assert.equal((await queued.result).kind, 'animation-query');
  await assert.rejects(
    startAnimationQuery({ ...input, requestId: randomUUID() }, { timeoutMs: 1 })
      .result,
    { code: 'ANIMATION_QUERY_TIMEOUT' },
  );
  await assert.rejects(
    startAnimationQuery({ ...input, command: 'project.file.write' }).result,
    { code: 'ANIMATION_QUERY_INVALID' },
  );
  const stopped = startAnimationQuery(input, { signal: AbortSignal.abort() });
  await assert.rejects(stopped.result, { code: 'ANIMATION_QUERY_CANCELLED' });
  await stopped.closed;
  const receipt = await startAnimationQuery({
    ...input,
    requestId: randomUUID(),
  }).result;
  const path = join(root, recipe.inspection.path),
    source = readFileSync(path, 'utf8');
  writeFileSync(path, source + '\n');
  try {
    await assert.rejects(
      verifyModelQueryReceipt(root, receipt.guards),
      /changed/i,
    );
  } finally {
    writeFileSync(path, source);
  }
  const requests = new ModelImportPreviewRequests(),
    requestId = randomUUID();
  let current = true;
  const late = requests.animationQuery(
    registry,
    {
      requestId,
      command: 'animation.compress.preview',
      input: compressionInput,
    },
    () => current,
    () => {
      current = false;
    },
  );
  await assert.rejects(late, /changed/i);
  const id = randomUUID();
  const pending = requests.animationQuery(
    registry,
    {
      requestId: id,
      command: 'animation.compress.preview',
      input: compressionInput,
    },
    () => true,
    () => {},
  );
  assert.equal(requests.cancel({}, id), false);
  assert.equal(requests.cancel(registry, id), true);
  await assert.rejects(pending, /cancel|abort/i);
  assert.equal(requests.cancel(registry, id), false);
  // Disposal aborts the same registry-owned executor and permits a clean new owner.
  const closing = registry.executeAsync(commands[0][0], commands[0][1]);
  registry.dispose();
  await assert.rejects(closing, /abort|cancel/i);
  const next = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
  await next.executeAsync(commands[0][0], commands[0][1]);
  next.dispose();
  assert.equal(readFileSync(path, 'utf8'), source);
  assert.equal(readFileSync(join(root, resourcePath), 'utf8'), resource.source);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        commands: commands.map((c) => c[0]),
        heartbeat,
        stages,
        readOnly: true,
        cancelled: true,
        sharedQueueAdmission: true,
        progressCallbackFailureCancels: true,
        timeout: true,
        mutationsRejected: true,
        staleRejected: true,
        ownerIsolation: true,
        lateResultRejected: true,
        disposeCancels: true,
        retryAfterCleanup: true,
      },
      null,
      2,
    ),
  );
  console.log(
    'PASS real animation background queries, responsiveness, cancellation, stale/owner guards and cleanup: ' +
      output,
  );
} finally {
  clearInterval(timer);
  registry.dispose();
}
