import type { EnvironmentPreset } from '../../../../contracts/environment-preset.ts';
import type { MaterialSource } from '../../../../contracts/material-source.ts';
import { useEffect, useState } from 'react';
import type { CommandResult } from '../../../../contracts/commands/result.ts';
import type {
  SharedAssetDraft,
  SharedAssetSummary,
  SharedAnimationInspection,
  SharedEffectInspection,
} from '../../../../contracts/shared-assets.ts';
import type {
  LibraryProjectContext,
  LibrarySourceRequest,
} from '../../../../contracts/library-manager.ts';

import { defaultEnvironment } from '../../../../environment/preset.ts';
import { EnvironmentFields } from './EnvironmentFields.tsx';
import { PreviewRequestOwner } from './preview-request-owner.ts';

const unwrap = <T,>(result: CommandResult<T>): T => {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};
export function LibrarySourceForm({
  libraryId,
  assets,
  project,
  existing,
  busy,
  run,
  onPrepared,
  onCancel,
  initialEnvironment,
}: {
  libraryId: string;
  assets: SharedAssetSummary[];
  project: LibraryProjectContext | null;
  existing: SharedAssetSummary | null;
  busy: boolean;
  run: (operation: () => Promise<void>) => Promise<void>;
  onPrepared: (draft: SharedAssetDraft, fromProject: boolean) => Promise<void>;
  onCancel: () => void;
  initialEnvironment?: EnvironmentPreset;
}) {
  const api = window.aiGameStudio.assetLibraries;
  const [sourceMode, setSourceMode] = useState<
    'file' | 'material' | 'project' | 'environment' | 'animation' | 'effect'
  >(
    existing?.kind === 'environment'
      ? 'environment'
      : existing?.kind === 'animation'
        ? 'animation'
        : existing?.kind === 'effect'
          ? 'effect'
          : 'file',
  );
  const [inspectionOwner] = useState(() => new PreviewRequestOwner());
  const [animationPath, setAnimationPath] = useState('');
  const [effectPath, setEffectPath] = useState('');
  const [effect, setEffect] = useState<SharedEffectInspection | null>(null);
  const [animation, setAnimation] = useState<SharedAnimationInspection | null>(
    null,
  );
  useEffect(() => {
    inspectionOwner.open();
    return () => inspectionOwner.close();
  }, [inspectionOwner]);
  const [name, setName] = useState(existing?.name ?? '');
  const [tags, setTags] = useState(existing?.tags.join(', ') ?? '');
  const [note, setNote] = useState('');
  const [license, setLicense] = useState('');
  const [selection, setSelection] = useState<{
    inputRef: string;
    names: string[];
  } | null>(null);
  const [resourceId, setResourceId] = useState('');
  const [color, setColor] = useState('#a8a097');
  const [roughness, setRoughness] = useState(0.7);
  const [metallic, setMetallic] = useState(0);
  const [dependencies, setDependencies] = useState<string[]>([]);
  const [environment, setEnvironment] = useState(
    initialEnvironment ?? defaultEnvironment(),
  );
  const candidates = assets.filter((a) => a.kind === 'texture' && !a.archived);
  const selectedAudio =
    sourceMode === 'file' &&
    selection?.names.length === 1 &&
    /\.wav$/i.test(selection.names[0]);
  const metadata = () => ({
    name,
    tags: tags
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean),
    note,
    ...(existing ? { assetId: existing.assetId } : {}),
  });
  async function prepare() {
    if (sourceMode === 'effect') {
      if (!effect || effect.sourcePath !== effectPath)
        throw new Error('请先检查选中的效果源。');
      await onPrepared(
        unwrap(
          await api.request(libraryId, 'projectEffectDraft', {
            ...metadata(),
            resourceId: effect.resourceId,
            effect: {
              sourcePath: effect.sourcePath,
              sourceHash: effect.sourceHash,
            },
          }),
        ),
        true,
      );
      return;
    }
    if (sourceMode === 'animation') {
      if (!animation || animation.sourcePath !== animationPath)
        throw new Error('请先检查选中的动画源。');
      const {
        sourcePath,
        sourceHash,
        skinId,
        previewClipId,
        resourceId: animationId,
      } = animation;
      await onPrepared(
        unwrap(
          await api.request(libraryId, 'projectAnimationDraft', {
            ...metadata(),
            resourceId: animationId,
            animation: { sourcePath, sourceHash, skinId, previewClipId },
          }),
        ),
        true,
      );
      return;
    }
    if (sourceMode === 'environment') {
      await onPrepared(
        unwrap(
          await api.request(libraryId, 'environmentDraft', {
            metadata: metadata(),
            preset: { ...environment, name },
          }),
        ),
        false,
      );
      return;
    }
    if (sourceMode === 'project') {
      const draft = unwrap(
        await api.request(libraryId, 'projectDraft', {
          ...metadata(),
          resourceId,
        }),
      );
      await onPrepared(draft, true);
      return;
    }
    const refs = (selectedAudio ? [] : candidates)
      .filter((a) => dependencies.includes(a.assetId))
      .map((a) => ({
        libraryId,
        assetId: a.assetId,
        revision: a.revision,
        releaseHash: a.releaseHash,
      }));
    let source: LibrarySourceRequest['source'];
    if (sourceMode === 'material') {
      const material: MaterialSource = {
        schemaVersion: '1.0.0',
        materialId: 'material:library-draft',
        name,
        baseColor: [
          parseInt(color.slice(1, 3), 16) / 255,
          parseInt(color.slice(3, 5), 16) / 255,
          parseInt(color.slice(5, 7), 16) / 255,
          1,
        ],
        pbr: { roughness, metallic },
      };
      if (refs[0]) {
        const release = unwrap(
          await api.request(libraryId, 'details', {
            assetId: refs[0].assetId,
            revision: refs[0].revision,
            releaseHash: refs[0].releaseHash,
          }),
        );
        material.baseColorTexture = { resourceId: release.content.resourceId };
      }
      source = { material };
    } else {
      if (!selection) throw new Error('请先选择源文件。');
      source = { inputRef: selection.inputRef };
    }
    await onPrepared(
      unwrap(
        await api.draftSource(libraryId, {
          metadata: metadata(),
          license,
          source,
          dependencies: refs,
        }),
      ),
      false,
    );
  }
  return (
    <section className="shared-asset-publish">
      <h3>{existing ? `为「${existing.name}」发布新版本` : '新增素材'}</h3>
      <p>
        素材内容和必要依赖将保存到库中。发布后保留历史版本，项目不会自动更新。
      </p>
      <div className="shared-asset-actions">
        <button
          disabled={busy || (!!existing && existing.kind !== 'environment')}
          className={sourceMode === 'environment' ? 'selected' : ''}
          onClick={() => setSourceMode('environment')}
        >
          创建环境预设
        </button>
        <button
          disabled={
            busy ||
            existing?.kind === 'environment' ||
            existing?.kind === 'animation' ||
            existing?.kind === 'effect'
          }
          className={sourceMode === 'file' ? 'selected' : ''}
          onClick={() => {
            setSourceMode('file');
            setDependencies([]);
          }}
        >
          从文件导入
        </button>
        <button
          disabled={
            busy ||
            existing?.kind === 'environment' ||
            existing?.kind === 'audio' ||
            existing?.kind === 'animation' ||
            existing?.kind === 'effect'
          }
          className={sourceMode === 'material' ? 'selected' : ''}
          onClick={() => {
            setSourceMode('material');
            setDependencies([]);
          }}
        >
          创建材质
        </button>
        <button
          disabled={
            busy ||
            !project ||
            existing?.kind === 'environment' ||
            existing?.kind === 'animation' ||
            existing?.kind === 'effect'
          }
          className={sourceMode === 'project' ? 'selected' : ''}
          onClick={() => setSourceMode('project')}
        >
          从当前项目入库
        </button>
        <button
          disabled={
            busy || !project || (!!existing && existing.kind !== 'animation')
          }
          className={sourceMode === 'animation' ? 'selected' : ''}
          onClick={() => setSourceMode('animation')}
        >
          项目骨骼动画
        </button>
        <button
          disabled={
            busy || !project || (!!existing && existing.kind !== 'effect')
          }
          className={sourceMode === 'effect' ? 'selected' : ''}
          onClick={() => setSourceMode('effect')}
        >
          项目复合效果
        </button>
      </div>
      <label>
        素材名称
        <input
          aria-label="素材名称"
          value={name}
          maxLength={256}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        标签，以逗号分隔
        <input
          aria-label="素材标签"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
        />
      </label>
      <label>
        版本说明
        <textarea
          aria-label="版本说明"
          value={note}
          maxLength={2048}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {sourceMode === 'environment' && (
        <EnvironmentFields
          value={environment}
          onChange={setEnvironment}
          disabled={busy}
        />
      )}
      {sourceMode === 'file' && (
        <>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const chosen = unwrap(await api.chooseSource());
                if (chosen) {
                  setSelection(chosen);
                  if (
                    chosen.names.length === 1 &&
                    /\.wav$/i.test(chosen.names[0])
                  )
                    setDependencies([]);
                  if (!name)
                    setName(
                      chosen.names[0].replace(
                        /\.(glb|gltf|obj|png|jpe?g|qoi|wav|material\.json)$/i,
                        '',
                      ),
                    );
                }
              })
            }
          >
            选择素材文件
          </button>
          <p>
            {selection?.names.join(' · ') ??
              '静态模型 GLB / glTF / OBJ、PNG / JPEG / sRGB QOI、PCM WAV 音频、材质源 .material.json'}
          </p>
          {selectedAudio && (
            <p>
              原始 PCM WAV · 最多 25
              MiB。保留文件原样，不转码；音频不需要贴图依赖。
            </p>
          )}
        </>
      )}
      {sourceMode === 'effect' && (
        <>
          <label>
            效果源
            <select
              aria-label="项目效果源"
              disabled={busy}
              value={effectPath}
              onChange={(e) => {
                inspectionOwner.invalidate();
                setEffectPath(e.target.value);
                setEffect(null);
              }}
            >
              <option value="">选择效果源</option>
              {(project?.effectSources ?? []).map((path) => (
                <option key={path} value={path}>
                  {path}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={busy || !effectPath}
            onClick={() =>
              void run(async () => {
                const current = inspectionOwner.begin();
                const inspected = unwrap(
                  await api.request(libraryId, 'projectEffectInspect', {
                    sourcePath: effectPath,
                  }),
                );
                if (current()) setEffect(inspected);
              })
            }
          >
            检查效果源
          </button>
          {!project?.effectSources?.length && <p>当前项目没有可选的效果源。</p>}
          {effect && (
            <p>
              {effect.resourceId} · {(effect.durationTicks / 60).toFixed(2)} 秒
              <br />
              {effect.layers.length} 层粒子 · {effect.audio.length} 段声音 ·{' '}
              {effect.lights.length} 盏瞬时灯光。
              保留时序和依赖；触发脚本与场景实例由项目单独管理。
            </p>
          )}
        </>
      )}
      {sourceMode === 'animation' && (
        <>
          <label>
            动画源
            <select
              aria-label="项目动画源"
              value={animationPath}
              disabled={busy}
              onChange={(e) => {
                inspectionOwner.invalidate();
                setAnimationPath(e.target.value);
                setAnimation(null);
              }}
            >
              <option value="">选择动画源</option>
              {(project?.animationSources ?? []).map((path) => (
                <option key={path} value={path}>
                  {path}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={busy || !animationPath}
            onClick={() =>
              void run(async () => {
                const current = inspectionOwner.begin();
                const inspected = unwrap(
                  await api.request(libraryId, 'projectAnimationInspect', {
                    sourcePath: animationPath,
                  }),
                );
                if (current()) setAnimation(inspected);
              })
            }
          >
            检查动画与模型绑定
          </button>
          {!project?.animationSources?.length && (
            <p>当前项目没有可选的动画源。</p>
          )}
          {animation && (
            <>
              <p>
                {animation.resourceId} · {animation.skinId}
                <br />
                关联模型：{animation.meshResourceId}
              </p>
              <label>
                默认预览动作
                <select
                  aria-label="默认动画预览动作"
                  value={animation.previewClipId}
                  disabled={busy}
                  onChange={(e) =>
                    setAnimation({
                      ...animation,
                      previewClipId: e.target.value,
                    })
                  }
                >
                  {animation.clips.map((clip) => (
                    <option key={clip.id} value={clip.id}>
                      {clip.id} ·{' '}
                      {(clip.durationTicks / animation.ticksPerSecond).toFixed(
                        2,
                      )}{' '}
                      秒
                    </option>
                  ))}
                </select>
              </label>
              <p>
                将保留全部 {animation.clips.length}{' '}
                个动作，以及关联模型、材质和贴图。项目的实例时钟和控制脚本不会入库。
              </p>
            </>
          )}
        </>
      )}
      {sourceMode === 'project' && (
        <label>
          选择已就绪的项目资源
          <select
            aria-label="项目源资源"
            value={resourceId}
            onChange={(e) => setResourceId(e.target.value)}
          >
            <option value="">选择资源</option>
            {project?.assets
              .filter(
                (a) =>
                  a.status === 'ready' &&
                  ['mesh', 'material', 'image', 'audio'].includes(
                    a.kind ?? '',
                  ) &&
                  (existing?.kind !== 'audio' || a.kind === 'audio'),
              )
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.id} · {a.path}
                </option>
              ))}
          </select>
        </label>
      )}
      {sourceMode === 'material' && (
        <div className="library-material-fields">
          <label>
            基础色
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
            />
          </label>
          <label>
            粗糙度
            <input
              aria-label="粗糙度"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={roughness}
              onChange={(e) => setRoughness(Number(e.target.value))}
            />
          </label>
          <label>
            金属度
            <input
              aria-label="金属度"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={metallic}
              onChange={(e) => setMetallic(Number(e.target.value))}
            />
          </label>
        </div>
      )}
      {sourceMode !== 'project' &&
        sourceMode !== 'animation' &&
        sourceMode !== 'effect' && (
          <>
            {!selectedAudio && sourceMode !== 'environment' && (
              <label>
                {sourceMode === 'material'
                  ? '基础色贴图（可选）'
                  : '材质源声明的库内贴图依赖（可选）'}
                <select
                  aria-label="贴图依赖"
                  multiple={sourceMode === 'file'}
                  value={
                    sourceMode === 'file'
                      ? dependencies
                      : (dependencies[0] ?? '')
                  }
                  onChange={(e) =>
                    setDependencies(
                      Array.from(e.target.selectedOptions)
                        .map((o) => o.value)
                        .filter(Boolean),
                    )
                  }
                >
                  {sourceMode === 'material' && (
                    <option value="">不使用贴图</option>
                  )}
                  {candidates.map((a) => (
                    <option key={a.assetId} value={a.assetId}>
                      {a.name} · r{a.revision}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              来源与使用许可
              <input
                aria-label="来源与使用许可"
                value={license}
                maxLength={2048}
                placeholder="例如：原创、CC0，或已获使用许可"
                onChange={(e) => setLicense(e.target.value)}
              />
            </label>
          </>
        )}
      <div className="shared-asset-actions">
        <button disabled={busy} onClick={onCancel}>
          取消
        </button>
        <button
          disabled={
            busy ||
            !name.trim() ||
            (sourceMode === 'animation'
              ? !animation || animation.sourcePath !== animationPath
              : sourceMode === 'effect'
                ? !effect || effect.sourcePath !== effectPath
                : sourceMode === 'environment'
                  ? false
                  : sourceMode === 'project'
                    ? !resourceId
                    : !license.trim() || (sourceMode === 'file' && !selection))
          }
          onClick={() => void run(prepare)}
        >
          准备入库预览
        </button>
      </div>
    </section>
  );
}
