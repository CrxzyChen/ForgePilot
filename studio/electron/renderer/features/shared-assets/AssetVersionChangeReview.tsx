import type { SharedAssetVersionReview } from '../../../../contracts/shared-asset-versions.ts';

import { VERSION_SAVE_NOTICE } from './AssetVersionChangeForm.tsx';

export function AssetVersionChangeReview({
  value,
}: {
  value: SharedAssetVersionReview;
}) {
  return (
    <section className="shared-version-change" aria-label="已应用实例版本审核">
      <h3>
        项目版本 r{value.from.revision} → r{value.to.revision}
      </h3>
      <dl>
        <dt>原库版本</dt>
        <dd>{value.from.releaseHash}</dd>
        <dt>目标库版本</dt>
        <dd>{value.to.releaseHash}</dd>
      </dl>
      <p>
        所选 {value.instances.length}{' '}
        个实例与资源、目录及项目库锁将在一次项目变更中更新。
      </p>
      <ul>
        {value.instances.map((row) => (
          <li key={`${row.kind}:${row.instanceId}`}>
            {row.kind === 'animation' ? '动画' : '效果'} · {row.instanceId}
            <small className="shared-version-hashes">
              源 {row.previousSourceHash} → {row.nextSourceHash}
            </small>
          </li>
        ))}
      </ul>
      <p className="shared-version-notice">{VERSION_SAVE_NOTICE}</p>
      <p>
        项目历史撤销会核对后续编辑并恢复本次变更前的文件；不会回滚运行中的物理状态或外部输入输出。
      </p>
    </section>
  );
}
