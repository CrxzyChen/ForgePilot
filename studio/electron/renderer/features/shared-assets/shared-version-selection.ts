import type {
  SharedAssetVersionChange,
  SharedAssetVersionDiscovery,
} from '../../../../contracts/shared-asset-versions.ts';
import type {
  LibraryImportReview,
  LibraryManagerApi,
} from '../../../../contracts/library-manager.ts';

export type VersionSelectionIdentity = {
  libraryId: string;
  assetId: string;
  kind: 'animation' | 'effect';
  installedReleaseHash: string;
};

/** Presentation guard only. The worker remains responsible for complete source,
 * binding, budget, compatibility and final candidate validation. */
export function assertVersionDiscovery(
  value: SharedAssetVersionDiscovery,
  expected: VersionSelectionIdentity,
): void {
  if (
    value.version !== 'shared-asset-version-instances/1' ||
    value.scope !== 'current-runtime-scene' ||
    value.libraryId !== expected.libraryId ||
    value.assetId !== expected.assetId ||
    value.kind !== expected.kind ||
    value.installedReleaseHash !== expected.installedReleaseHash ||
    !Array.isArray(value.candidates) ||
    value.candidates.length > 64 ||
    !Array.isArray(value.conflicts) ||
    !value.scene ||
    typeof value.scene.path !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.scene.sourceHash)
  )
    throw new Error('实例检查结果与当前项目素材不匹配，请重新检查。');
  const seen = new Set<string>();
  for (const row of value.candidates) {
    const item = row.selection;
    if (
      !row.instanceId ||
      seen.has(row.instanceId) ||
      typeof row.label !== 'string' ||
      item.kind !== expected.kind ||
      item.instanceId !== row.instanceId ||
      item.scenePath !== value.scene.path ||
      item.expectedSceneHash !== value.scene.sourceHash ||
      !/^[a-f0-9]{64}$/.test(item.expectedSourceHash)
    )
      throw new Error('实例检查结果包含重复或失效的实例，请重新检查。');
    seen.add(row.instanceId);
  }
}

export function versionChangeForSelection(
  value: SharedAssetVersionDiscovery,
  selectedIds: readonly string[],
  expected: VersionSelectionIdentity,
): SharedAssetVersionChange | undefined {
  assertVersionDiscovery(value, expected);
  if (value.conflicts.length)
    throw new Error('存在实例冲突；请先处理冲突并重新检查。');
  const selected = new Set(selectedIds);
  if (
    selected.size !== selectedIds.length ||
    selected.size > 64 ||
    selectedIds.some(
      (id) => !value.candidates.some((row) => row.instanceId === id),
    )
  )
    throw new Error('所选实例已失效，请重新检查。');
  if (!value.candidates.length) return undefined;
  if (!selected.size) throw new Error('请明确勾选要切换版本的实例。');
  return {
    version: 'shared-asset-version-change/1',
    instances: value.candidates
      .filter((row) => selected.has(row.instanceId))
      .map((row) => structuredClone(row.selection)),
  };
}

/** A late prepared token still owns a host proposal; retire it instead of
 * installing a review for a different selection or a closed manager. */
export async function prepareVersionSelection(
  api: Pick<LibraryManagerApi, 'prepareImport' | 'cancel'>,
  expected: VersionSelectionIdentity,
  target: { revision: number; releaseHash: string },
  discovery: SharedAssetVersionDiscovery,
  selectedIds: readonly string[],
  current: () => boolean,
): Promise<LibraryImportReview | null> {
  if (!current()) return null;
  const versionChange = versionChangeForSelection(
    discovery,
    selectedIds,
    expected,
  );
  const result = await api.prepareImport(expected.libraryId, {
    assetId: expected.assetId,
    revision: target.revision,
    releaseHash: target.releaseHash,
    expectedInstalledHash: expected.installedReleaseHash,
    ...(versionChange ? { versionChange } : {}),
  });
  if (!result.ok)
    throw new Error(`${result.error.code}: ${result.error.message}`);
  const review = result.value;
  const transition = review.versionChangeReview;
  const matches =
    review.intent === 'import' &&
    review.libraryId === expected.libraryId &&
    review.assetId === expected.assetId &&
    review.revision === target.revision &&
    review.releaseHash === target.releaseHash &&
    (versionChange
      ? transition?.version === 'shared-asset-version-review/1' &&
        transition.from.releaseHash === expected.installedReleaseHash &&
        transition.to.releaseHash === target.releaseHash &&
        transition.to.revision === target.revision &&
        transition.savedGames === 'source-revision-validation-required' &&
        transition.instances.length === versionChange.instances.length &&
        versionChange.instances.every((selected) =>
          transition.instances.some(
            (row) =>
              row.kind === selected.kind &&
              row.instanceId === selected.instanceId &&
              row.previousSourceHash === selected.expectedSourceHash &&
              /^[a-f0-9]{64}$/.test(row.nextSourceHash),
          ),
        )
      : transition === undefined);
  if (!current() || !matches) {
    const cancelled = await api.cancel(review.token);
    if (!cancelled.ok)
      throw new Error(`${cancelled.error.code}: ${cancelled.error.message}`);
    if (!matches && current())
      throw new Error('版本审核结果与所选素材不匹配，已取消。');
    return null;
  }
  return review;
}
