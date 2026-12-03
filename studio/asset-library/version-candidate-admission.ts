import type { FileState } from '../contracts/project-transaction.ts';
import type { SharedAssetVersionCandidateAdmission } from '../contracts/library-operations.ts';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { compileNativePlayerPackage } from '../compiler/native-player-package.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { nativeUiBackendIdentityV2 } from '../compiler/native-ui-backend-v2.ts';
import { parseProjectManifest } from '../project/project-schema.ts';
import { validatePlayerPresentation } from '../presentation/player-preflight.ts';
import {
  captureChangeSetAssetSource,
  fingerprintChangeSetAssetSource,
} from '../workspace/changesets/asset-source-snapshot.ts';
import { removePreviewScratch } from '../workspace/changesets/preview-scratch.ts';
import {
  workspaceFingerprint,
  WORKSPACE_FINGERPRINT_EXCLUDED,
} from '../workspace/workspace-fingerprint.ts';

import { fail, hash, safeRead } from './files.ts';

type CandidatePlan = { before: FileState[]; after: FileState[] };
export type VersionCandidateHost = {
  cacheRoot: string;
  inspectorExecutable: string;
  uiFontPath: string;
};

const inside = (root: string, path: string) => {
  const part = relative(root, path);
  return (
    part === '' ||
    (!isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep))
  );
};
const bytes = (file: FileState) => {
  if (
    file.encoding !== undefined &&
    file.encoding !== 'base64' &&
    file.encoding !== 'utf8'
  )
    fail('候选文件编码无效。');
  return file.content === null
    ? null
    : Buffer.from(file.content, file.encoding ?? 'utf8');
};

/** Cold multi-file admission only. The existing ChangeSet snapshot owns source /
 * asset budgets and stable copies; the ordinary compiler owns the full package.
 * This never executes a guest, starts a window or writes the original project.
 * The returned hashes describe admission, not runtime or GPU qualification. */
export function admitSharedAssetVersionCandidate(
  root: string,
  plan: CandidatePlan,
  expectedFingerprint: string,
  host: VersionCandidateHost,
  signal?: AbortSignal,
): SharedAssetVersionCandidateAdmission {
  const check = () => {
    if (signal?.aborted)
      fail('素材版本准备已取消。', 'ASSET_LIBRARY_CANCELLED');
  };
  check();
  if (
    ![host.cacheRoot, host.inspectorExecutable, host.uiFontPath].every(
      (path) => typeof path === 'string' && isAbsolute(path),
    )
  )
    fail('版本候选编译需要明确的宿主缓存、解码器和字体路径。');
  const sourceRoot = realpathSync(root);
  mkdirSync(host.cacheRoot, { recursive: true });
  const cacheRoot = realpathSync(host.cacheRoot);
  if (inside(sourceRoot, cacheRoot)) fail('版本候选目录必须位于原项目之外。');
  const backend = {
    imageInspectorExecutable: host.inspectorExecutable,
    uiFontPath: host.uiFontPath,
  };
  const backendIdentity = nativeUiBackendIdentityV2(backend);
  const temporary = mkdtempSync(join(cacheRoot, 'aigame-library-version-'));
  const candidateRoot = join(temporary, 'project');
  try {
    if (workspaceFingerprint(sourceRoot) !== expectedFingerprint)
      fail('版本准备期间项目已变化。', 'ASSET_LIBRARY_PROJECT_CHANGED');
    check();
    const captured = captureChangeSetAssetSource(sourceRoot, candidateRoot);
    const original = new Map<string, string | null>();
    for (const file of plan.before) {
      assertModelTransactionPaths(sourceRoot, [file.path]);
      if (
        original.has(file.path) ||
        file.path.split('/').some((p) => WORKSPACE_FINGERPRINT_EXCLUDED.has(p))
      )
        fail('版本候选包含重复或非作者文件路径。');
      const value = bytes(file),
        expected = value === null ? null : hash(value);
      if ((captured.hashes.get(file.path) ?? null) !== expected)
        fail(
          '版本候选的原文件守卫已变化：' + file.path,
          'ASSET_LIBRARY_PROJECT_CHANGED',
        );
      original.set(file.path, expected);
    }
    const proposed = new Map<string, string | null>();
    for (const file of plan.after) {
      check();
      if (!original.has(file.path) || proposed.has(file.path))
        fail('版本候选缺少原文件守卫或包含重复路径：' + file.path);
      assertModelTransactionPaths(candidateRoot, [file.path]);
      const value = bytes(file),
        nextHash = value === null ? null : hash(value);
      proposed.set(file.path, nextHash);
      if (nextHash === original.get(file.path)) continue;
      const target = join(candidateRoot, file.path);
      if (value === null) rmSync(target, { force: true });
      else {
        mkdirSync(dirname(target), { recursive: true });
        assertModelTransactionPaths(candidateRoot, [file.path]);
        writeFileSync(target, value);
      }
    }
    if (proposed.size !== original.size) fail('版本候选必须保留所有只读守卫。');
    // Validate the complete candidate's original source/asset budgets and all
    // catalog hash identities before ordinary compilation, including new files.
    const candidate = captureChangeSetAssetSource(candidateRoot);
    for (const [path, expected] of proposed)
      if ((candidate.hashes.get(path) ?? null) !== expected)
        fail('版本候选文件与已准备事务不一致：' + path);
    for (const [path, expected] of captured.hashes)
      if (!proposed.has(path) && candidate.hashes.get(path) !== expected)
        fail('版本候选改变了未选择文件：' + path);
    check();
    const manifest = parseProjectManifest(
      safeRead(candidateRoot, 'project.aigame.json').toString('utf8'),
    );
    const compiled = compileNativePlayerPackage(
      candidateRoot,
      { id: manifest.id, name: manifest.name, version: 'development' },
      manifest.entry.scene,
      manifest.engine.version,
      validatePlayerPresentation,
      backend,
    );
    check();
    if (nativeUiBackendIdentityV2(backend) !== backendIdentity)
      fail('版本候选准入期间宿主后端已变化。', 'NATIVE_UI_BACKEND_CHANGED');
    if (
      fingerprintChangeSetAssetSource(candidateRoot) !== candidate.fingerprint
    )
      fail('完整编译期间候选源码发生变化。', 'ASSET_LIBRARY_PROJECT_CHANGED');
    if (workspaceFingerprint(sourceRoot) !== expectedFingerprint)
      fail('版本准备期间项目已变化。', 'ASSET_LIBRARY_PROJECT_CHANGED');
    return {
      version: 'shared-asset-version-candidate/1' as const,
      sourceFingerprint: expectedFingerprint,
      capturedSourceHash: captured.fingerprint,
      candidateHash: candidate.fingerprint,
      packageHash: hash(JSON.stringify(compiled.payload)),
      backendIdentity,
    };
  } finally {
    // `temporary` is the freshly allocated child owned by this invocation.
    removePreviewScratch(temporary);
  }
}
