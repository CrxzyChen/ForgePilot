import { useState } from 'react';
import { ImportedModelEditForm } from './ImportedModelEditForm.tsx';

export function ImportedModelTextureEditor({
  importId,
  descriptorHash,
  id,
  imageHash,
  assets,
  disabled,
  channel = 'baseColorTexture',
}: {
  importId: string;
  descriptorHash: string;
  id: string;
  imageHash: string | null;
  assets: Array<Record<string, unknown>>;
  disabled: boolean;
  channel?:
    | 'baseColorTexture'
    | 'emissiveTexture'
    | 'normalTexture'
    | 'metallicRoughnessTexture'
    | 'occlusionTexture';
}) {
  const [draft, setDraft] = useState<{
    hash: string;
    value: { resourceId: string; sha256: string } | null;
  } | null>(null);
  const images = assets.flatMap((asset) => {
    if (
      asset.kind !== 'image' ||
      asset.status !== 'ready' ||
      typeof asset.id !== 'string' ||
      typeof asset.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(asset.sha256) ||
      !['image/png', 'image/jpeg'].includes(String(asset.mime))
    )
      return [];
    return [
      {
        id: asset.id,
        hash: asset.sha256,
        name: typeof asset.name === 'string' ? asset.name : asset.id,
      },
    ];
  });
  return (
    <ImportedModelEditForm
      importId={importId}
      descriptorHash={descriptorHash}
      disabled={disabled}
      custom={{
        label:
          channel === 'occlusionTexture'
            ? 'AO 贴图'
            : channel === 'baseColorTexture'
              ? '材质贴图'
              : channel === 'normalTexture'
                ? '法线贴图'
                : channel === 'metallicRoughnessTexture'
                  ? '金属粗糙度贴图'
                  : '自发光贴图',
        changed: !!draft && (draft.value !== null || !!imageHash),
        expectedHash: draft?.hash ?? descriptorHash,
        reset: () => setDraft(null),
        fields: (locked) => (
          <>
            <label className="model-property">
              <span>
                {channel === 'occlusionTexture'
                  ? 'AO 贴图'
                  : channel === 'baseColorTexture'
                    ? '底色贴图'
                    : channel === 'normalTexture'
                      ? '法线贴图'
                      : channel === 'metallicRoughnessTexture'
                        ? '金属／粗糙度贴图'
                        : '自发光贴图'}
              </span>
              <select
                aria-label={
                  channel === 'occlusionTexture'
                    ? '导入材质 AO 贴图'
                    : channel === 'baseColorTexture'
                      ? '导入材质贴图'
                      : channel === 'normalTexture'
                        ? '导入材质法线贴图'
                        : channel === 'metallicRoughnessTexture'
                          ? '导入材质金属粗糙度贴图'
                          : '导入材质自发光贴图'
                }
                value={draft ? (draft.value?.resourceId ?? 'remove') : ''}
                disabled={locked}
                onChange={(event) => {
                  const value = event.target.value;
                  if (!value) {
                    setDraft(null);
                    return;
                  }
                  const image = images.find((image) => image.id === value);
                  if (value !== 'remove' && !image) return;
                  setDraft({
                    hash: draft?.hash ?? descriptorHash,
                    value: image
                      ? { resourceId: image.id, sha256: image.hash }
                      : null,
                  });
                }}
              >
                <option value="">保持当前贴图</option>
                <option value="remove" disabled={!imageHash}>
                  移除贴图
                </option>
                {images.map((image) => (
                  <option key={image.id} value={image.id}>
                    {image.name}
                  </option>
                ))}
              </select>
            </label>
            <p
              data-import-image-hash={imageHash ?? 'none'}
              title={imageHash ?? undefined}
            >
              当前：{imageHash ? imageHash.slice(0, 12) : '无贴图'}
            </p>
            {!images.length && (
              <p>没有可用的 PNG/JPEG，请先在资源面板导入图片。</p>
            )}
            <p>确认后保存图片快照；原始模型不变。</p>
            {draft && (
              <button disabled={locked} onClick={() => setDraft(null)}>
                重置贴图草稿
              </button>
            )}
          </>
        ),
        operation: () => {
          if (!draft || draft.hash !== descriptorHash)
            throw new Error('模型版本已改变，请重置贴图草稿。');
          if (
            draft.value &&
            !images.some(
              (image) =>
                image.id === draft.value!.resourceId &&
                image.hash === draft.value!.sha256,
            )
          )
            throw new Error('图片资源已改变或不可用，请重新选择。');
          return {
            kind: 'material.texture',
            id,
            value: draft.value,
            ...(channel !== 'baseColorTexture' ? { channel } : {}),
          };
        },
      }}
    />
  );
}
