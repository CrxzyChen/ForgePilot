import type { SharedAssetOperationResults } from '../../../../contracts/library-operations.ts';
import { useState } from 'react';
import type {
  LibraryProjectContext,
  LibraryImportReview,
} from '../../../../contracts/library-manager.ts';
import { EnvironmentFields } from './EnvironmentFields.tsx';
import { SharedAssetPreview } from './SharedAssetPreview.tsx';

export function EnvironmentApplyForm({
  local,
  scenes,
  busy,
  run,
  onPrepared,
}: {
  local: NonNullable<LibraryProjectContext['environments']>['presets'][number];
  scenes: NonNullable<LibraryProjectContext['environments']>['scenes'];
  busy: boolean;
  run: (operation: () => Promise<void>) => Promise<void>;
  onPrepared: (review: LibraryImportReview) => void;
}) {
  const [parameters, setParameters] = useState(local.preset),
    [scenePath, setScenePath] = useState(scenes[0]?.path ?? ''),
    [sunId, setSunId] = useState(
      scenes[0]?.suns.length === 1 ? scenes[0].suns[0].id : '',
    ),
    [lamps, setLamps] = useState<string[]>([]);
  const scene = scenes.find((s) => s.path === scenePath);
  const [visual, setVisual] = useState<
    SharedAssetOperationResults['environmentPreview'] | null
  >(null);
  return (
    <section className="shared-asset-publish environment-application">
      <h3>调整并应用项目副本</h3>
      <p>
        只替换所选太阳的昼夜、天气及勾选灯光的夜灯设置。参数进入场景后可继续在检查器调整，库版本和其他对象保持独立。
      </p>
      <label>
        目标场景
        <select
          aria-label="环境目标场景"
          disabled={busy}
          value={scenePath}
          onChange={(e) => {
            setScenePath(e.target.value);
            const s = scenes.find((s) => s.path === e.target.value);
            setSunId(s?.suns.length === 1 ? s.suns[0].id : '');
            setLamps([]);
          }}
        >
          {scenes.map((s) => (
            <option key={s.path} value={s.path}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        太阳对象
        <select
          aria-label="环境太阳对象"
          disabled={busy}
          value={sunId}
          onChange={(e) => setSunId(e.target.value)}
        >
          <option value="">选择现有方向光</option>
          {scene?.suns.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset disabled={busy}>
        <legend>应用夜灯设置的点光源</legend>
        {scene?.lamps.length ? (
          scene.lamps.map((l) => (
            <label key={l.id}>
              <input
                type="checkbox"
                checked={lamps.includes(l.id)}
                onChange={(e) =>
                  setLamps(
                    e.target.checked
                      ? [...lamps, l.id]
                      : lamps.filter((id) => id !== l.id),
                  )
                }
              />
              {l.name}
            </label>
          ))
        ) : (
          <p>场景没有可选点光源。</p>
        )}
      </fieldset>
      <EnvironmentFields
        value={parameters}
        onChange={(value) => {
          setParameters(value);
          setVisual(null);
        }}
        disabled={busy}
      />
      <button
        disabled={busy}
        onClick={() =>
          void run(async () => {
            const result =
              await window.aiGameStudio.assetLibraries.previewEnvironment(
                parameters,
              );
            if (!result.ok) throw new Error(result.error.message);
            setVisual(result.value);
          })
        }
      >
        预览调整后的昼夜
      </button>
      {visual && <SharedAssetPreview value={visual} />}
      <button
        disabled={busy || !scene || !sunId || lamps.length > 4}
        onClick={() =>
          void run(async () => {
            const result =
              await window.aiGameStudio.assetLibraries.prepareEnvironment({
                libraryId: local.libraryId,
                assetId: local.assetId,
                expectedSourceHash: local.sourceHash,
                scenePath,
                expectedSceneHash: scene!.sourceHash,
                sunObjectId: sunId,
                nightLightObjectIds: lamps,
                parameters,
              });
            if (!result.ok) throw new Error(result.error.message);
            onPrepared(result.value);
          })
        }
      >
        预览应用到场景
      </button>
    </section>
  );
}
