import { useState } from 'react';
import type {
  LibraryImportReview,
  LibraryProjectContext,
} from '../../../../contracts/library-manager.ts';

type Context = NonNullable<LibraryProjectContext['effects']>;
export function EffectApplyForm({
  local,
  context,
  busy,
  run,
  onPrepared,
}: {
  local: Context['presets'][number];
  context: Context;
  busy: boolean;
  run: (operation: () => Promise<void>) => Promise<void>;
  onPrepared: (review: LibraryImportReview) => void;
}) {
  const source = local.source;
  const cues = [...source.layers, ...source.audio, ...source.lights];
  const [instanceId, setInstanceId] = useState('effect:instance');
  const [systemId, setSystemId] = useState(
    context.systems.length === 1 ? context.systems[0] : '',
  );
  const [busId, setBusId] = useState(
    context.buses.length === 1 ? context.buses[0] : '',
  );
  const [slots, setSlots] = useState<Record<string, number>>(() =>
    Object.fromEntries(cues.map((c) => [c.id, 1])),
  );
  return (
    <section className="shared-asset-publish effect-application">
      <h3>应用项目效果副本</h3>
      <p>
        为所选系统准备可复用的粒子、声音与灯光槽位。触发时机由游戏脚本决定；应用后可从项目历史撤销。
      </p>
      <p>目标场景：{context.scene?.name ?? '没有已选中的 3D 运行场景'}</p>
      <label>
        实例标识
        <input
          aria-label="效果实例标识"
          disabled={busy}
          value={instanceId}
          maxLength={100}
          onChange={(e) => setInstanceId(e.target.value)}
        />
      </label>
      <label>
        控制系统
        <select
          aria-label="效果控制系统"
          disabled={busy}
          value={systemId}
          onChange={(e) => setSystemId(e.target.value)}
        >
          <option value="">选择现有系统</option>
          {context.systems.map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
      </label>
      {source.audio.length > 0 && (
        <label>
          音频总线
          <select
            aria-label="效果音频总线"
            disabled={busy}
            value={busId}
            onChange={(e) => setBusId(e.target.value)}
          >
            <option value="">选择现有总线</option>
            {context.buses.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </label>
      )}
      <fieldset disabled={busy}>
        <legend>各段效果的并发槽位</legend>
        {cues.map((cue) => (
          <label key={cue.id}>
            {cue.id}
            <input
              type="number"
              aria-label={`效果槽位 ${cue.id}`}
              min={1}
              max={source.lights.some((l) => l.id === cue.id) ? 4 : 16}
              step={1}
              value={slots[cue.id]}
              onChange={(e) =>
                setSlots({ ...slots, [cue.id]: Number(e.target.value) })
              }
            />
          </label>
        ))}
      </fieldset>
      <p>
        将检查整个场景的粒子、声音和灯光容量。资源内容和时序仍来自当前锁定版本。
      </p>
      <button
        disabled={
          busy ||
          !context.scene ||
          !systemId ||
          !instanceId ||
          (source.audio.length > 0 && !busId)
        }
        onClick={() =>
          void run(async () => {
            const result =
              await window.aiGameStudio.assetLibraries.prepareEffect({
                libraryId: local.libraryId,
                assetId: local.assetId,
                expectedSourceHash: local.sourceHash,
                scenePath: context.scene!.path,
                expectedSceneHash: context.scene!.sourceHash,
                instanceId,
                systemId,
                slots,
                busId: source.audio.length ? busId : null,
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
