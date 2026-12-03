import type { FileState } from '../contracts/project-transaction.ts';
import { readProjectManifest } from '../project/project-schema.ts';
import { join } from 'node:path';
import type {
  SharedAssetRelease,
  SharedAssetLock,
  SharedAssetInstallation,
} from '../contracts/shared-assets.ts';
import { parseEnvironmentPreset } from '../environment/preset.ts';
import { fail, hash, json, optionalRead, LIBRARY_LIMITS } from './files.ts';

export function planEnvironmentInstall(
  root: string,
  release: SharedAssetRelease,
  releaseHash: string,
  sourceFiles: Map<string, Buffer>,
  lock: SharedAssetLock,
  prior?: SharedAssetInstallation,
) {
  const lockPath = 'assets/library-lock.json';
  const project = readProjectManifest(join(root, 'project.aigame.json'));
  const slot = hash(release.libraryId + '/' + release.assetId).slice(0, 24);
  const id =
    prior?.resourceId ??
    'lib-' + hash(project.id).slice(0, 16) + ':' + slot + '/environment';
  const file = release.content.files[0];
  const preset = parseEnvironmentPreset(
    JSON.parse(sourceFiles.get(file.path)!.toString('utf8')),
  );
  if (preset.presetId !== release.content.resourceId)
    fail('环境预设源身份不符。');
  preset.presetId = id;
  const path = 'assets/library/' + slot + '/environment.environment.json';
  const encoded = json(preset),
    before: FileState[] = [];
  const state = (p: string, b: Buffer | null): FileState => ({
    path: p,
    content: b?.toString('base64') ?? null,
    encoding: 'base64',
  });
  for (const p of [lockPath, 'project.aigame.json', path])
    before.push(state(p, optionalRead(root, p, LIBRARY_LIMITS.metadata)));
  if (prior) {
    if (
      prior.files.length !== 1 ||
      prior.files[0].path !== path ||
      Object.keys(prior.assets).length ||
      Object.keys(prior.runtime).length
    )
      fail('环境预设项目副本所有权无效。');
    const bytes = optionalRead(root, path, 16384);
    if (!bytes || hash(bytes) !== prior.files[0].sha256)
      fail('项目环境预设有本地修改，未覆盖。', 'ASSET_LIBRARY_LOCAL_CONFLICT');
  } else if (before.at(-1)!.content !== null) fail('环境预设目标文件已存在。');
  const owned: SharedAssetInstallation = {
    libraryId: release.libraryId,
    assetId: release.assetId,
    revision: release.revision,
    releaseHash,
    name: release.name,
    kind: 'environment',
    resourceId: id,
    identities: { [release.content.resourceId]: id },
    files: [{ path, bytes: encoded.length, sha256: hash(encoded) }],
    assets: {},
    runtime: {},
  };
  const next: SharedAssetLock = {
    version:
      ['shared-asset-lock/3', 'shared-asset-lock/4', 'shared-asset-lock/5'].includes(lock.version)
        ? lock.version
        : 'shared-asset-lock/2',
    installations: [...lock.installations.filter((i) => i !== prior), owned],
  };
  if (
    next.installations.length > 256 ||
    json(next).length > LIBRARY_LIMITS.metadata
  )
    fail('项目素材锁超过预算。');
  return {
    before,
    after: [
      ...before.filter((f) => f.path === 'project.aigame.json'),
      state(path, encoded),
      state(lockPath, json(next)),
    ],
    label: '引入环境预设 ' + release.name + ' r' + release.revision,
    message: '已保存独立环境预设副本；选择目标场景后应用。',
    data: owned,
  };
}
