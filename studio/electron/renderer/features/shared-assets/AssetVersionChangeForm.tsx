import { useEffect, useState } from 'react';
import type { LibraryImportReview } from '../../../../contracts/library-manager.ts';
import type { SharedAssetVersionDiscovery } from '../../../../contracts/shared-asset-versions.ts';
import { PreviewRequestOwner } from './preview-request-owner.ts';
import {
  assertVersionDiscovery,
  prepareVersionSelection,
  type VersionSelectionIdentity,
} from './shared-version-selection.ts';

export const VERSION_SAVE_NOTICE =
  '旧存档仍按项目源版本校验，版本不匹配会拒绝加载。此次切换不迁移正在运行的游戏状态；选择旧库版本也不等同于恢复原项目的全部文件。';

export function AssetVersionChangeForm({
  identity,
  fromRevision,
  target,
  busy,
  run,
  onPrepared,
}: {
  identity: VersionSelectionIdentity;
  fromRevision: number;
  target: { revision: number; releaseHash: string };
  busy: boolean;
  run: (operation: () => Promise<void>) => Promise<void>;
  onPrepared: (review: LibraryImportReview) => void;
}) {
  const api = window.aiGameStudio.assetLibraries;
  const [owner] = useState(() => new PreviewRequestOwner());
  const [discovery, setDiscovery] =
    useState<SharedAssetVersionDiscovery | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    owner.open();
    return () => owner.close();
  }, [owner]);

  async function inspect() {
    const current = owner.begin();
    setChecking(true);
    setDiscovery(null);
    setSelected([]);
    setError('');
    try {
      const result = await api.request(
        identity.libraryId,
        'projectVersionInstances',
        {
          assetId: identity.assetId,
          expectedInstalledHash: identity.installedReleaseHash,
        },
      );
      if (!current()) return;
      if (!result.ok)
        throw new Error(`${result.error.code}: ${result.error.message}`);
      assertVersionDiscovery(result.value, identity);
      setDiscovery(result.value);
    } catch (reason) {
      if (current()) setError(String(reason));
    } finally {
      if (current()) setChecking(false);
    }
  }

  return (
    <section className="shared-asset-publish shared-version-change">
      <h3>
        {target.revision < fromRevision
          ? '回退项目素材版本'
          : '升级项目素材版本'}
      </h3>
      <p>
        项目 r{fromRevision} → 所选库版本 r{target.revision}
      </p>
      <p>
        明确选择当前运行场景中要更新的实例；目标兼容性、未选引用和本地修改将在准备审核时检查。
      </p>
      <p className="shared-version-notice">{VERSION_SAVE_NOTICE}</p>
      <button disabled={busy || checking} onClick={() => void inspect()}>
        {checking
          ? '正在检查已应用实例…'
          : discovery
            ? '重新检查实例'
            : '检查已应用实例'}
      </button>
      {checking && (
        <output className="shared-version-status">
          正在读取当前项目绑定，可切换素材或关闭管理器。
        </output>
      )}
      {error && (
        <p role="alert" className="shared-version-error">
          {error}
        </p>
      )}
      {discovery && (
        <>
          <p>
            当前运行场景：{discovery.scene.name} · {discovery.scene.path}
          </p>
          {discovery.conflicts.length > 0 && (
            <div role="alert" className="shared-version-error">
              <p>存在冲突，无法准备版本切换。请处理后重新检查。</p>
              <ul>
                {discovery.conflicts.map((conflict, index) => (
                  <li key={`${conflict.path}:${index}`}>
                    {conflict.instanceId ?? '未识别实例'} · {conflict.path} ·{' '}
                    {conflict.code}：{conflict.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {discovery.candidates.length ? (
            <fieldset
              disabled={busy || checking || discovery.conflicts.length > 0}
            >
              <legend>
                选择要切换版本的实例（{selected.length}/
                {discovery.candidates.length}）
              </legend>
              {discovery.candidates.map((row) => (
                <label className="shared-version-instance" key={row.instanceId}>
                  <input
                    type="checkbox"
                    checked={selected.includes(row.instanceId)}
                    aria-label={`迁移实例 ${row.instanceId}`}
                    onChange={(event) =>
                      setSelected(
                        event.target.checked
                          ? [...selected, row.instanceId]
                          : selected.filter((id) => id !== row.instanceId),
                      )
                    }
                  />
                  <span>
                    <strong>{row.label}</strong>
                    <small>{row.instanceId}</small>
                    <small>
                      {row.selection.kind === 'animation'
                        ? `时钟 ${row.selection.clockKey.object} / ${row.selection.clockKey.component} · ${row.selection.skinKeys.length} 个蒙皮绑定`
                        : `系统 ${row.selection.systemId} · ${Object.keys(row.selection.slots).length} 段效果 · 总线 ${row.selection.busId ?? '无声音'}`}
                    </small>
                  </span>
                </label>
              ))}
            </fieldset>
          ) : !discovery.conflicts.length ? (
            <p>
              当前场景未发现已应用实例；可以只审核资源副本切换，其他引用仍须通过检查。
            </p>
          ) : null}
          <div className="shared-asset-actions">
            <button
              disabled={
                busy ||
                checking ||
                discovery.conflicts.length > 0 ||
                (!!discovery.candidates.length && !selected.length)
              }
              onClick={() =>
                void run(async () => {
                  const review = await prepareVersionSelection(
                    api,
                    identity,
                    target,
                    discovery,
                    selected,
                    owner.current(),
                  );
                  if (review) onPrepared(review);
                })
              }
            >
              {discovery.candidates.length
                ? '审核所选实例版本切换'
                : '审核仅切换资源副本'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
