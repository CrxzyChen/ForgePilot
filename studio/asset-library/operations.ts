import type { SharedAssetVersionChange } from '../contracts/shared-asset-versions.ts';
import type { EffectApplyInput } from '../contracts/effect-application.ts';
import type { EnvironmentApplyInput } from '../contracts/environment-preset.ts';
import type { LibraryCatalogEdit } from '../contracts/library-catalog.ts';
import type {
  LibrarySourceInput,
  LibraryReleaseRef,
  SharedAssetOperationInputs,
  SharedAssetOperationResults,
  SharedAssetOperation,
  SharedAssetWorkerInput,
} from '../contracts/library-operations.ts';

import { isAbsolute } from 'node:path';
import type {
  SharedAssetPublishInput,
  SharedAnimationPublishInput,
  SharedEffectPublishInput,
} from '../contracts/shared-assets.ts';
import { SharedAssetStore } from './store.ts';
import { planSharedAssetInstall } from './project-install.ts';
import {
  draftProjectAsset,
  publishProjectAsset,
  stageSharedAsset,
  draftProjectAnimation,
  draftProjectEffect,
} from './project-bridge.ts';
import { previewSharedAsset } from './preview.ts';
import { draftLibrarySource } from './source-import.ts';
import {
  libraryStatus,
  editLibraryCatalog,
  libraryDeletionInventory,
} from './catalog.ts';
import { workspaceFingerprint } from '../workspace/workspace-fingerprint.ts';
import { fail } from './files.ts';
import { inspectProjectAnimationSource } from './animation.ts';
import { inspectProjectEffectSource } from './effect.ts';
import { draftEnvironment } from './environment.ts';
import { previewEnvironment } from '../environment/preview.ts';
import { planEnvironmentApply } from '../environment/project.ts';
import { planEffectApply } from '../effects/project.ts';
import { projectEffects } from '../effects/project-context.ts';

import { admitSharedAssetVersionCandidate } from './version-candidate-admission.ts';
import { discoverVersionInstances } from './version-instances.ts';

export function validateSharedAssetOperation(
  operation: unknown,
  input: unknown,
): asserts operation is SharedAssetOperation {
  const fields = {
    environmentPreview: ['preset'],
    environmentDraft: ['metadata', 'preset'],
    environmentPrepare: [
      'libraryId',
      'assetId',
      'expectedSourceHash',
      'scenePath',
      'expectedSceneHash',
      'sunObjectId',
      'nightLightObjectIds',
      'parameters',
    ],
    effectPrepare: [
      'libraryId',
      'assetId',
      'expectedSourceHash',
      'scenePath',
      'expectedSceneHash',
      'systemId',
      'instanceId',
      'slots',
      'busId',
    ],
    effectProjectContext: [],
    status: [],
    initialize: [],
    deletionInventory: [],
    catalogEdit: [
      'expectedHash',
      'operation',
      'name',
      'description',
      'assetId',
      'tags',
    ],
    sourceDraft: ['metadata', 'license', 'source', 'dependencies', 'extension'],
    sourcePublish: ['draftHash'],
    projectDraft: ['resourceId', 'name', 'tags', 'note', 'assetId'],
    projectAnimationInspect: ['sourcePath'],
    projectEffectInspect: ['sourcePath'],
    projectVersionInstances: ['assetId', 'expectedInstalledHash'],
    projectEffectDraft: [
      'resourceId',
      'name',
      'tags',
      'note',
      'assetId',
      'effect',
    ],
    projectAnimationDraft: [
      'resourceId',
      'name',
      'tags',
      'note',
      'assetId',
      'animation',
    ],
    projectPublish: ['draftHash'],
    projectPrepare: [
      'assetId',
      'revision',
      'releaseHash',
      'expectedInstalledHash',
      'versionChange',
    ],
    revisions: ['assetId'],
    details: ['assetId', 'revision', 'releaseHash'],
    preview: ['assetId', 'revision', 'releaseHash', 'clipId'],
    draftPreview: ['draftHash', 'clipId'],
    previewCancel: [],
  } as const;
  if (
    typeof operation !== 'string' ||
    !Object.hasOwn(fields, operation) ||
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    JSON.stringify(input).length > 65536 ||
    Object.keys(input).some(
      (key) =>
        !(
          fields[operation as SharedAssetOperation] as readonly string[]
        ).includes(key),
    )
  )
    fail('素材库操作参数无效。');
}
export async function executeSharedAssetOperation(
  task: SharedAssetWorkerInput,
  signal?: AbortSignal,
) {
  validateSharedAssetOperation(task.operation, task.input);
  if (
    ![task.libraryRoot, task.inspectorExecutable].every(
      (p) => typeof p === 'string' && isAbsolute(p),
    )
  )
    fail('素材库宿主路径无效。');
  const projectRoot = () => {
    if (!task.projectRoot || !isAbsolute(task.projectRoot))
      fail('此操作需要一个活动项目。');
    return task.projectRoot;
  };
  if (task.operation === 'environmentPrepare') {
    const root = projectRoot(),
      fingerprint = workspaceFingerprint(root);
    const plan = planEnvironmentApply(
      root,
      task.input as EnvironmentApplyInput,
    );
    if (workspaceFingerprint(root) !== fingerprint)
      fail('准备期间项目已变化。');
    return {
      kind: 'shared-assets' as const,
      requestId: task.requestId,
      value: { plan, fingerprint },
    };
  }
  if (task.operation === 'effectPrepare') {
    if (
      typeof task.effectRecipePath !== 'string' ||
      !isAbsolute(task.effectRecipePath)
    )
      fail('效果应用缺少可信宿主 recipe 路径。');
    const root = projectRoot(),
      fingerprint = workspaceFingerprint(root);
    const plan = planEffectApply(root, task.input as EffectApplyInput, {
      recipePath: task.effectRecipePath,
      inspectorExecutable: task.inspectorExecutable,
    });
    if (workspaceFingerprint(root) !== fingerprint)
      fail('准备期间项目已变化。');
    return {
      kind: 'shared-assets' as const,
      requestId: task.requestId,
      value: { plan, fingerprint },
    };
  }
  if (task.operation === 'effectProjectContext')
    return {
      kind: 'shared-assets' as const,
      requestId: task.requestId,
      value: projectEffects(projectRoot()),
    };
  if (task.operation === 'projectVersionInstances') {
    if (!task.libraryId) fail('实例发现缺少已连接素材库身份。');
    const root = projectRoot(), fingerprint = workspaceFingerprint(root);
    const value = discoverVersionInstances(root, task.libraryId,
      task.input as SharedAssetOperationInputs['projectVersionInstances'],
      { recipePath: task.effectRecipePath });
    if (workspaceFingerprint(root) !== fingerprint) fail('实例发现期间项目已变化。');
    return { kind: 'shared-assets' as const, requestId: task.requestId, value };
  }
  if (task.operation === 'environmentPreview')
    return {
      kind: 'shared-assets' as const,
      requestId: task.requestId,
      value: await previewEnvironment(
        (task.input as { preset: unknown }).preset,
        task.inspectorExecutable,
        signal,
      ),
    };
  const store =
    task.operation === 'initialize'
      ? SharedAssetStore.initialize(task.libraryRoot)
      : new SharedAssetStore(task.libraryRoot);
  if (task.libraryId && task.libraryId !== store.libraryId)
    fail(
      '连接目录中的库身份已变化，请重新连接。',
      'ASSET_LIBRARY_IDENTITY_CHANGED',
    );
  const args = task.input as LibraryReleaseRef & {
    draftHash: string;
    expectedInstalledHash: string | null;
    versionChange?: SharedAssetVersionChange;
    clipId?: string;
  };
  let value: SharedAssetOperationResults[SharedAssetOperation];
  switch (task.operation) {
    case 'environmentDraft':
      value = draftEnvironment(
        store,
        task.input as SharedAssetOperationInputs['environmentDraft'],
      );
      break;
    case 'initialize':
    case 'status':
      value = libraryStatus(store);
      break;
    case 'catalogEdit':
      editLibraryCatalog(store, task.input as LibraryCatalogEdit);
      value = libraryStatus(store);
      break;
    case 'deletionInventory':
      value = libraryDeletionInventory(store);
      break;
    case 'sourceDraft':
      if (!task.cacheRoot || !isAbsolute(task.cacheRoot))
        fail('缺少素材准备目录。');
      value = draftLibrarySource(
        store,
        task.cacheRoot,
        task.input as LibrarySourceInput,
        task.inspectorExecutable,
      );
      break;
    case 'sourcePublish':
      if (
        store.readDraft(args.draftHash).release.content.sourceProject !== null
      )
        fail('项目捕获需要项目发布桥接。');
      value = store.publish(args.draftHash);
      break;
    case 'projectDraft':
      value = draftProjectAsset(
        store,
        projectRoot(),
        task.input as SharedAssetPublishInput,
        task.inspectorExecutable,
      );
      break;
    case 'projectAnimationInspect':
      value = inspectProjectAnimationSource(
        projectRoot(),
        (task.input as { sourcePath: string }).sourcePath,
      );
      break;
    case 'projectEffectInspect':
      value = inspectProjectEffectSource(
        projectRoot(),
        (task.input as { sourcePath: string }).sourcePath,
      );
      break;
    case 'projectEffectDraft':
      value = draftProjectEffect(
        store,
        projectRoot(),
        task.input as SharedEffectPublishInput,
        task.inspectorExecutable,
      );
      break;
    case 'projectAnimationDraft':
      value = draftProjectAnimation(
        store,
        projectRoot(),
        task.input as SharedAnimationPublishInput,
        task.inspectorExecutable,
      );
      break;
    case 'projectPublish':
      value = publishProjectAsset(store, projectRoot(), args.draftHash);
      break;
    case 'projectPrepare': {
      const root = projectRoot(),
        fingerprint = workspaceFingerprint(root);
      const sourceRef = stageSharedAsset(
        store,
        root,
        args.assetId,
        args.revision,
        args.releaseHash,
      );
      const plan = planSharedAssetInstall(
        root,
        root,
        {
          sourceRef,
          expectedInstalledHash: args.expectedInstalledHash,
          ...(args.versionChange === undefined
            ? {}
            : { versionChange: args.versionChange }),
        },
        task.inspectorExecutable,
        { recipePath: task.effectRecipePath },
      );
      let candidateAdmission:
        | ReturnType<typeof admitSharedAssetVersionCandidate>
        | undefined;
      if (args.versionChange !== undefined) {
        if (!task.cacheRoot || !task.uiFontPath)
          fail('版本候选编译缺少明确的宿主缓存或字体路径。');
        candidateAdmission = admitSharedAssetVersionCandidate(
          root,
          plan,
          fingerprint,
          {
            cacheRoot: task.cacheRoot,
            inspectorExecutable: task.inspectorExecutable,
            uiFontPath: task.uiFontPath,
          },
          signal,
        );
      }
      if (fingerprint !== workspaceFingerprint(root))
        fail(
          '准备期间项目已变化，请重新预览。',
          'ASSET_LIBRARY_PROJECT_CHANGED',
        );
      value = {
        plan,
        fingerprint,
        ...(candidateAdmission ? { candidateAdmission } : {}),
      };
      break;
    }
    case 'revisions':
      value = store.revisions(args.assetId);
      break;
    case 'details':
      value = store.read(args.assetId, args.revision, args.releaseHash).release;
      break;
    case 'preview': {
      const selected = store.read(
        args.assetId,
        args.revision,
        args.releaseHash,
      );
      value = await previewSharedAsset(
        store.root,
        selected.release,
        task.inspectorExecutable,
        signal,
        selected.releaseHash,
        { clipId: args.clipId, effectRecipePath: task.effectRecipePath },
      );
      break;
    }
    case 'draftPreview':
      value = await previewSharedAsset(
        store.root,
        store.readDraft(args.draftHash).release,
        task.inspectorExecutable,
        signal,
        args.draftHash,
        { clipId: args.clipId, effectRecipePath: task.effectRecipePath },
      );
      break;
    case 'previewCancel':
      return fail('预览取消由宿主请求生命周期处理，不能转交新工作进程。');
    default:
      return fail('未知素材操作。');
  }
  return { kind: 'shared-assets' as const, requestId: task.requestId, value };
}
