import { join } from 'node:path';
import { readProjectManifest } from '../project/project-schema.ts';
import type {
  SharedAssetPublishInput,
  SharedAnimationPublishInput,
  SharedEffectPublishInput,
} from '../contracts/shared-assets.ts';
import { captureSharedAsset } from './capture.ts';
import {
  digest,
  fail,
  hash,
  json,
  LIBRARY_LIMITS,
  putImmutable,
  safeRead,
} from './files.ts';
import { SharedAssetStore } from './store.ts';

/** Explicit transfer boundary; the library itself never owns a project session. */
export function draftProjectAsset(
  store: SharedAssetStore,
  root: string,
  input: SharedAssetPublishInput,
  inspector: string,
) {
  const project = readProjectManifest(join(root, 'project.aigame.json'));
  return store.draft(
    captureSharedAsset(root, input.resourceId, inspector, {
      id: project.id,
      name: project.name,
    }),
    input,
  );
}

/** Animation is an explicit authoring root, not an inferred extension of a mesh. */
export function draftProjectAnimation(
  store: SharedAssetStore,
  root: string,
  input: SharedAnimationPublishInput,
  inspector: string,
) {
  const project = readProjectManifest(join(root, 'project.aigame.json'));
  const { animation, ...metadata } = input;
  if (!animation) fail('动画入库需要明确的源、版本、蒙皮与预览动作。');
  return store.draft(
    captureSharedAsset(
      root,
      input.resourceId,
      inspector,
      {
        id: project.id,
        name: project.name,
      },
      animation,
    ),
    metadata,
  );
}

export function publishProjectAsset(
  store: SharedAssetStore,
  root: string,
  draftHash: string,
) {
  const { release } = store.readDraft(draftHash);
  const project = readProjectManifest(join(root, 'project.aigame.json'));
  if (release.content.sourceProject?.id !== project.id)
    fail('待确认的素材来源项目不符。');
  for (const guard of release.content.sourceGuards) {
    if (
      typeof guard.path !== 'string' ||
      (!/^(assets|models)\//.test(guard.path) &&
        !(
          release.version === 'shared-asset-release/5' &&
          release.content.kind === 'animation' &&
          guard.path === release.content.animation?.sourcePath
        ) &&
        !(
          release.version === 'shared-asset-release/6' &&
          release.content.kind === 'effect' &&
          guard.path === release.content.effect?.sourcePath
        ))
    )
      fail('源校验路径无效。');
    digest(guard.sha256);
    if (
      !Number.isSafeInteger(guard.bytes) ||
      guard.bytes < 0 ||
      guard.bytes > LIBRARY_LIMITS.bytes ||
      hash(
        safeRead(
          root,
          guard.path,
          Math.max(guard.bytes, LIBRARY_LIMITS.metadata),
        ),
      ) !== guard.sha256
    )
      fail(
        '源项目在入库预览后变化，请重新预览。',
        'ASSET_LIBRARY_SOURCE_CHANGED',
      );
  }
  return store.publish(draftHash);
}

/** Capture selected pure effect data and typed dependencies; never apply a scene recipe. */
export function draftProjectEffect(
  store: SharedAssetStore,
  root: string,
  input: SharedEffectPublishInput,
  inspector: string,
) {
  const project = readProjectManifest(join(root, 'project.aigame.json'));
  const { effect, ...metadata } = input;
  if (!effect) fail('效果入库需要明确的源与版本。');
  return store.draft(
    captureSharedAsset(
      root,
      input.resourceId,
      inspector,
      { id: project.id, name: project.name },
      undefined,
      effect,
    ),
    metadata,
  );
}

export function stageSharedAsset(
  store: SharedAssetStore,
  projectRoot: string,
  assetId: string,
  revision: number,
  expectedHash: string,
) {
  const { release, releaseHash, files } = store.payload(
    assetId,
    revision,
    expectedHash,
  );
  const base = '.aigame/local/shared-asset-inputs/' + releaseHash;
  for (const file of release.content.files)
    putImmutable(
      projectRoot,
      base + '/blobs/' + file.sha256,
      files.get(file.path)!,
    );
  putImmutable(projectRoot, base + '/release.json', json(release));
  return releaseHash;
}
