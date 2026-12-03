import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import type {
  SharedAssetDraft,
  SharedAssetPublishInput,
  SharedAssetRelease,
  SharedAssetSummary,
} from '../contracts/shared-assets.ts';
import type { captureSharedAsset } from './capture.ts';
import { libraryCatalog } from './catalog.ts';
import { parseEnvironmentPreset } from '../environment/preset.ts';
import { sharedEffectPackage, validateSharedEffect } from './effect.ts';
import {
  sharedAnimationPackage,
  validateSharedAnimation,
} from './animation.ts';
import {
  sharedAudioMetadata,
  SHARED_AUDIO_FILE_LIMIT,
  validateSharedAudio,
} from './audio.ts';
import {
  LIBRARY_LIMITS,
  digest,
  fail,
  hash,
  json,
  parseJson,
  putImmutable,
  safeRead,
  semantic,
} from './files.ts';

const releasePath = (assetId: string, revision: number) =>
  'releases/' +
  hash(assetId) +
  '/r' +
  String(revision).padStart(6, '0') +
  '.json';
export function latestSharedAssets(summaries: Iterable<SharedAssetSummary>) {
  const latest = new Map<string, SharedAssetSummary>();
  for (const item of summaries)
    if ((latest.get(item.assetId)?.revision ?? 0) < item.revision)
      latest.set(item.assetId, item);
  return [...latest.values()].sort((a, b) => a.name.localeCompare(b.name));
}
export function validateRelease(value: SharedAssetRelease): SharedAssetRelease {
  if (
    !value ||
    ![
      'shared-asset-release/1',
      'shared-asset-release/2',
      'shared-asset-release/3',
      'shared-asset-release/4',
      'shared-asset-release/5',
      'shared-asset-release/6',
    ].includes(value.version) ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1 ||
    value.revision > 999999 ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    value.name.length > 256 ||
    !Array.isArray(value.tags) ||
    value.tags.length > 16 ||
    value.tags.some((t) => typeof t !== 'string' || t.length > 64) ||
    typeof value.note !== 'string' ||
    value.note.length > 2048 ||
    typeof value.createdAt !== 'string'
  )
    fail('素材发布清单无效。');
  semantic(value.libraryId);
  semantic(value.assetId);
  if (value.previousHash !== null) digest(value.previousHash);
  const content = value.content;
  if (
    !content ||
    ![
      'model',
      'material',
      'texture',
      'environment',
      'audio',
      'animation',
      'effect',
    ].includes(content.kind) ||
    (content.kind === 'environment' &&
      value.version !== 'shared-asset-release/3') ||
    (content.kind === 'audio' && value.version !== 'shared-asset-release/4') ||
    (content.kind === 'animation' &&
      value.version !== 'shared-asset-release/5') ||
    (content.kind === 'effect' && value.version !== 'shared-asset-release/6') ||
    (value.version === 'shared-asset-release/6' && content.kind !== 'effect') ||
    (content.kind !== 'animation' && Object.hasOwn(content, 'animation')) ||
    (content.kind !== 'effect' && Object.hasOwn(content, 'effect')) ||
    !Array.isArray(content.files) ||
    !content.files.length ||
    content.files.length > LIBRARY_LIMITS.files ||
    !Array.isArray(content.assets) ||
    (content.kind !== 'environment' && !content.assets.length) ||
    content.assets.length > LIBRARY_LIMITS.files ||
    !Array.isArray(content.provenance) ||
    !Array.isArray(content.sourceGuards) ||
    content.sourceGuards.length > LIBRARY_LIMITS.files + 1 ||
    (content.sourceProject === null
      ? value.version === 'shared-asset-release/1'
      : !content.sourceProject ||
        typeof content.sourceProject.id !== 'string' ||
        typeof content.sourceProject.name !== 'string')
  )
    fail('素材依赖闭包无效。');
  semantic(content.resourceId);
  const animation =
    content.kind === 'animation' ? sharedAnimationPackage(content) : undefined;
  const effect =
    content.kind === 'effect' ? sharedEffectPackage(content) : undefined;
  const paths = new Set<string>();
  let total = 0;
  for (const file of content.files) {
    digest(file.sha256);
    if (
      typeof file.path !== 'string' ||
      (!/^(assets|models)\//.test(file.path) &&
        file.path !== animation?.sourcePath &&
        file.path !== effect?.sourcePath) ||
      /[\\:]/.test(file.path) ||
      Array.from(file.path).some((character) => character.charCodeAt(0) < 32) ||
      file.path
        .split('/')
        .some((s) => !s || s === '.' || s === '..' || /[. ]$/.test(s)) ||
      !Number.isSafeInteger(file.bytes) ||
      file.bytes < 0 ||
      paths.has(file.path.toLowerCase())
    )
      fail('素材依赖路径或长度无效。');
    paths.add(file.path.toLowerCase());
    total += file.bytes;
  }
  if (total !== content.payloadBytes || total > LIBRARY_LIMITS.bytes)
    fail('素材包字节预算或统计不符。');
  const identities = new Set<string>();
  for (const asset of content.assets) {
    semantic(asset.id);
    digest(asset.sha256);
    if (
      identities.has(asset.id) ||
      !['mesh', 'material', 'image', 'audio'].includes(asset.kind) ||
      (asset.kind === 'audio' &&
        content.kind !== 'audio' &&
        content.kind !== 'effect') ||
      asset.status !== 'ready' ||
      typeof asset.path !== 'string' ||
      !paths.has(asset.path.toLowerCase()) ||
      !content.files.some(
        (f) =>
          f.path === asset.path &&
          f.bytes === asset.bytes &&
          f.sha256 === asset.sha256,
      )
    )
      fail('素材资源记录与包内容不符。');
    identities.add(asset.id);
  }
  if (content.kind === 'environment') {
    if (
      content.assets.length !== 0 ||
      content.files.length !== 1 ||
      !content.files[0].path.startsWith('assets/environments/') ||
      !content.files[0].path.endsWith('.environment.json') ||
      content.payloadBytes > 16384
    )
      fail('环境预设只交付一个有界参数文件，不含运行资源句柄。');
    return value;
  }
  if (content.kind === 'animation' || content.kind === 'effect') return value;
  const primary = content.assets.find((a) => a.id === content.resourceId);
  if (
    !primary ||
    primary.kind !==
      (
        {
          model: 'mesh',
          texture: 'image',
          material: 'material',
          audio: 'audio',
          animation: 'mesh',
        } as const
      )[content.kind]
  )
    fail('素材主资源类型或身份不符。');
  if (content.kind === 'audio') {
    const metadata = sharedAudioMetadata(primary);
    if (
      content.assets.length !== 1 ||
      !primary.path.startsWith('assets/') ||
      !primary.path.toLowerCase().endsWith('.wav') ||
      !['audio/wav', 'audio/x-wav'].includes(primary.mime) ||
      primary.bytes > SHARED_AUDIO_FILE_LIMIT ||
      content.files.length !== metadata.size + 1 ||
      content.files.some(
        (file) =>
          file.path !== primary.path &&
          (!metadata.has(file.path) ||
            file.bytes > LIBRARY_LIMITS.metadata ||
            (metadata.get(file.path) !== undefined &&
              metadata.get(file.path) !== file.sha256)),
      ) ||
      json(content.provenance).length > LIBRARY_LIMITS.metadata
    )
      fail('音频发布只允许一个有界 WAV 与明确的来源元数据。');
  }
  return value;
}

/** No project state lives here. Releases and blobs are immutable; indexes are projections. */
export class SharedAssetStore {
  readonly root: string;
  readonly libraryId: string;
  constructor(root: string) {
    this.root = realpathSync(root);
    const marker = parseJson<{ version: string; libraryId: string }>(
      safeRead(this.root, 'library.json'),
    );
    if (marker.version !== 'shared-asset-library/1')
      fail('该目录不是受支持的共享素材库。');
    semantic(marker.libraryId);
    this.libraryId = marker.libraryId;
  }
  static initialize(root: string) {
    mkdirSync(root, { recursive: true });
    if (existsSync(join(root, 'library.json')))
      return new SharedAssetStore(root);
    if (readdirSync(root).length)
      fail('请为新素材库选择空目录；现有文件不会覆盖。');
    putImmutable(
      root,
      'library.json',
      json({
        version: 'shared-asset-library/1',
        libraryId: 'library:' + randomUUID(),
      }),
    );
    return new SharedAssetStore(root);
  }
  private summaries() {
    const directory = 'releases';
    assertModelTransactionPaths(this.root, [directory]);
    if (!existsSync(join(this.root, directory))) return [];
    const result: SharedAssetSummary[] = [];
    let total = 0;
    for (const folder of readdirSync(join(this.root, directory), {
      withFileTypes: true,
    })) {
      if (!folder.isDirectory() || !/^[a-f0-9]{64}$/.test(folder.name))
        fail('素材版本目录无效。');
      const path = directory + '/' + folder.name;
      assertModelTransactionPaths(this.root, [path]);
      for (const name of readdirSync(join(this.root, path)).sort()) {
        if (name.includes('.pending-')) continue;
        if (
          !/^r[0-9]{6}\.json$/.test(name) ||
          result.length >= LIBRARY_LIMITS.releases
        )
          fail('素材版本索引无效或超过预算。');
        const bytes = safeRead(this.root, path + '/' + name);
        total += bytes.length;
        if (total > 64 * 1024 * 1024) fail('素材索引元数据超过预算。');
        result.push(this.releaseSummary(path + '/' + name, bytes));
      }
    }
    return result;
  }
  releaseSummary(path: string, bytes: Buffer) {
    const release = validateRelease(parseJson(bytes));
    if (release.libraryId !== this.libraryId || releasePath(release.assetId, release.revision) !== path)
      fail('素材版本身份与位置不符。');
    return this.summary(release, hash(bytes));
  }
  summary(
    release: SharedAssetRelease,
    releaseHash: string,
  ): SharedAssetSummary {
    return {
      assetId: release.assetId,
      name: release.name,
      kind: release.content.kind,
      tags: release.tags,
      revision: release.revision,
      releaseHash,
      payloadBytes: release.content.payloadBytes,
      fileCount: release.content.files.length,
      sourceProject: release.content.sourceProject,
    };
  }
  list() {
    return latestSharedAssets(this.summaries());
  }
  revisions(assetId: string) {
    semantic(assetId);
    return this.summaries()
      .filter((item) => item.assetId === assetId)
      .sort((a, b) => b.revision - a.revision);
  }
  read(assetId: string, revision: number, expectedHash?: string) {
    semantic(assetId);
    if (!Number.isSafeInteger(revision) || revision < 1 || revision > 999999)
      fail('素材版本无效。');
    const bytes = safeRead(this.root, releasePath(assetId, revision)),
      releaseHash = hash(bytes);
    if (expectedHash !== undefined) {
      digest(expectedHash);
      if (releaseHash !== expectedHash) fail('素材版本摘要已变化。');
    }
    const release = validateRelease(parseJson(bytes));
    if (
      release.libraryId !== this.libraryId ||
      release.assetId !== assetId ||
      release.revision !== revision
    )
      fail('素材版本身份不符。');
    return { release, releaseHash };
  }
  private verifyBlobs(release: SharedAssetRelease) {
    const files = new Map<string, Buffer>();
    for (const file of release.content.files) {
      const bytes = safeRead(
        this.root,
        'blobs/sha256/' + file.sha256,
        file.bytes,
      );
      if (bytes.length !== file.bytes || hash(bytes) !== file.sha256)
        fail('素材依赖损坏：' + file.path, 'ASSET_LIBRARY_INTEGRITY');
      files.set(file.path, bytes);
    }
    if (release.content.kind === 'environment') {
      const preset = parseEnvironmentPreset(
        parseJson(files.get(release.content.files[0].path)!),
      );
      if (preset.presetId !== release.content.resourceId)
        fail('环境预设身份与发布记录不符。');
    } else if (release.content.kind === 'audio') {
      const audio = release.content.assets[0];
      validateSharedAudio(files.get(audio.path)!);
      for (const path of sharedAudioMetadata(audio).keys())
        parseJson(files.get(path)!);
    } else if (release.content.kind === 'animation') {
      validateSharedAnimation(release.content, files);
    } else if (release.content.kind === 'effect') {
      validateSharedEffect(release.content, files);
    }
    return files;
  }
  draft(
    captured: ReturnType<typeof captureSharedAsset>,
    input: Omit<SharedAssetPublishInput, 'resourceId'>,
  ): SharedAssetDraft {
    if (
      !input ||
      typeof input.name !== 'string' ||
      typeof input.note !== 'string' ||
      !Array.isArray(input.tags)
    )
      fail('入库参数无效。');
    const assetId = input.assetId ?? 'asset:' + randomUUID();
    semantic(assetId);
    const head = this.revisions(assetId)[0];
    if (libraryCatalog(this).value.assets[assetId]?.archived)
      fail('请先从回收区恢复素材，再发布新版本。', 'ASSET_LIBRARY_ARCHIVED');
    if (input.assetId && !head) fail('更新的素材身份不存在；请创建新素材。');
    if (head && head.kind !== captured.content.kind)
      fail('同一素材的版本不能改变资源种类。');
    const release = validateRelease({
      version:
        captured.content.kind === 'effect'
          ? 'shared-asset-release/6'
          : captured.content.kind === 'animation'
            ? 'shared-asset-release/5'
            : captured.content.kind === 'audio'
              ? 'shared-asset-release/4'
              : captured.content.kind === 'environment'
                ? 'shared-asset-release/3'
                : 'shared-asset-release/2',
      libraryId: this.libraryId,
      assetId,
      revision: (head?.revision ?? 0) + 1,
      name: input.name.trim(),
      tags: input.tags,
      note: input.note,
      createdAt: new Date().toISOString(),
      previousHash: head?.releaseHash ?? null,
      content: captured.content,
    });
    const bytes = json(release);
    if (bytes.length > LIBRARY_LIMITS.metadata)
      fail('素材发布元数据超过预算。');
    if (release.content.kind === 'animation')
      validateSharedAnimation(release.content, captured.files);
    if (release.content.kind === 'effect')
      validateSharedEffect(release.content, captured.files);
    for (const file of release.content.files) {
      const payload = captured.files.get(file.path);
      if (
        !payload ||
        payload.length !== file.bytes ||
        hash(payload) !== file.sha256
      )
        fail('捕获的素材内容与摘要不符。');
      if (release.content.kind === 'audio') {
        if (file.path === release.content.assets[0].path)
          validateSharedAudio(payload);
        else parseJson(payload);
      }
      putImmutable(this.root, 'blobs/sha256/' + file.sha256, payload);
    }
    const draftHash = hash(bytes);
    putImmutable(this.root, 'drafts/' + draftHash + '.json', bytes);
    return { draftHash, release };
  }
  readDraft(draftHash: string) {
    digest(draftHash);
    const bytes = safeRead(this.root, 'drafts/' + draftHash + '.json');
    if (hash(bytes) !== draftHash) fail('待确认草稿已变化。');
    const release = validateRelease(parseJson(bytes));
    if (release.libraryId !== this.libraryId) fail('草稿不属于当前素材库。');
    return { release, bytes };
  }
  publish(draftHash: string) {
    const { release, bytes } = this.readDraft(draftHash);
    if (libraryCatalog(this).value.assets[release.assetId]?.archived)
      fail('素材已进入回收区，未发布草稿。', 'ASSET_LIBRARY_ARCHIVED');
    const head = this.revisions(release.assetId)[0];
    if (
      (head?.releaseHash ?? null) !== release.previousHash ||
      (head?.revision ?? 0) + 1 !== release.revision
    )
      fail('素材已有新版本，请重新预览。', 'ASSET_LIBRARY_RELEASE_CONFLICT');
    this.verifyBlobs(release);
    // The immutable release hash is also the exact confirmed draft hash.
    putImmutable(
      this.root,
      releasePath(release.assetId, release.revision),
      bytes,
    );
    return this.summary(release, draftHash);
  }
  payload(assetId: string, revision: number, expectedHash: string) {
    const { release, releaseHash } = this.read(assetId, revision, expectedHash);
    return { release, releaseHash, files: this.verifyBlobs(release) };
  }
}
