import type { CommandResult } from '../../contracts/commands/result.ts';
import { useState } from 'react';
import type { AnimationSceneBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationSource } from '../../contracts/animation-source.ts';
import type { AnimationRetargetBinding } from '../../contracts/animation-bindings.ts';

const unwrap = <T,>(r: CommandResult<T>) => {
  if (!r.ok) throw Error(r.error.message);
  return r.value;
};
export function SceneAnimationRetarget({
  binding,
  meshId,
  files,
  locked,
  run,
  propose,
}: {
  binding: AnimationSceneBinding | null;
  meshId: string;
  files: string[];
  locked: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  propose: (binding: AnimationRetargetBinding) => Promise<void>;
}) {
  const saved = binding?.schemaVersion === '1.4.0' ? binding : null;
  const [targetPath, setTargetPath] = useState(binding?.sourcePath ?? '');
  const [sourcePath, setSourcePath] = useState(
    saved?.retarget.sourcePath ?? '',
  );
  const [profilePath, setProfilePath] = useState(
    saved?.retarget.profilePath ?? '',
  );
  const [clips, setClips] = useState<AnimationSource['clips']>([]);
  const [clipId, setClipId] = useState(saved?.state.clipId ?? '');
  const api = window.aiGameStudio.workspace;
  return (
    <details className="scene-animation-retarget">
      <summary>动作重定向绑定</summary>
      <p>
        目标动画源的蒙皮须匹配当前模型；动作源提供片段。刷新映射修订会保留现有播放位置。
      </p>
      {(
        [
          [
            '目标动画源',
            targetPath,
            setTargetPath,
            files.filter(
              (p) =>
                p.startsWith('animations/') && p.endsWith('.animation.json'),
            ),
          ],
          [
            '提供动作的源',
            sourcePath,
            setSourcePath,
            files.filter(
              (p) =>
                p.startsWith('animations/') && p.endsWith('.animation.json'),
            ),
          ],
          [
            '场景动作映射',
            profilePath,
            setProfilePath,
            files.filter((p) => p.endsWith('.retarget.json')),
          ],
        ] as const
      ).map(([label, value, setter, paths]) => (
        <label key={label} className="component-field">
          <span>{label}</span>
          <select
            aria-label={label}
            value={value}
            disabled={locked}
            onChange={(e) => {
              setter(e.target.value);
              if (label === '提供动作的源') {
                setClips([]);
                setClipId('');
              }
            }}
          >
            <option value="">选择文件</option>
            {paths.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
      ))}
      <div className="model-part-actions">
        <button
          disabled={locked || !sourcePath}
          onClick={() =>
            void run(async () => {
              const file = unwrap(await api.readText(sourcePath));
              const data = unwrap(
                await api.execute('animation.query', {
                  path: sourcePath,
                  expectedSourceHash: file.hash,
                }),
              ).data as { source: AnimationSource };
              if (!data.source.clips.length)
                throw Error('动作源没有可播放片段。');
              setClips(data.source.clips);
              setClipId(
                data.source.clips.some((c) => c.id === clipId)
                  ? clipId
                  : data.source.clips[0].id,
              );
            })
          }
        >
          读取重定向片段
        </button>
      </div>
      <label className="component-field">
        <span>动作片段</span>
        <select
          aria-label="重定向动作片段"
          value={clipId}
          disabled={locked || !clips.length}
          onChange={(e) => setClipId(e.target.value)}
        >
          {!clips.length && (
            <option value={clipId}>{clipId || '先读取动作源'}</option>
          )}
          {clips.map((c) => (
            <option key={c.id} value={c.id}>
              {c.id}
            </option>
          ))}
        </select>
      </label>
      <div className="model-part-actions">
        <button
          disabled={
            locked || !targetPath || !sourcePath || !profilePath || !clipId
          }
          onClick={() =>
            void run(async () => {
              const targetFile = unwrap(await api.readText(targetPath));
              const sourceFile = unwrap(await api.readText(sourcePath));
              const profileFile = unwrap(await api.readText(profilePath));
              const target = JSON.parse(targetFile.source) as AnimationSource;
              const source = JSON.parse(sourceFile.source) as AnimationSource;
              const profile = JSON.parse(profileFile.source);
              unwrap(
                await api.execute('animation.retarget.preview', {
                  sourcePath,
                  targetPath,
                  profilePath,
                  expectedSourceHash: sourceFile.hash,
                  expectedTargetHash: targetFile.hash,
                  expectedProfileHash: profileFile.hash,
                  profile,
                }),
              );
              const skin = target.skins.find(
                (s) =>
                  s.meshResourceId === meshId &&
                  s.skeletonId === profile.targetSkeletonId,
              );
              if (!skin) throw Error('映射目标骨架的蒙皮不匹配当前模型。');
              if (!source.clips.some((c) => c.id === clipId))
                throw Error('动作片段已改变，请重新读取。');
              const settings = JSON.parse(
                unwrap(await api.readText('settings/project.json')).source,
              );
              const state =
                saved &&
                saved.retarget.sourcePath === sourcePath &&
                saved.state.animationId === source.animationId &&
                saved.state.clipId === clipId
                  ? saved.state
                  : {
                      schemaVersion: '1.0.0' as const,
                      instanceId: 'animation-instance:' + crypto.randomUUID(),
                      animationId: source.animationId,
                      clipId,
                      simulationTicksPerSecond: settings.tickRate,
                      anchorTick: 0,
                      positionTick: 0,
                      speed: { numerator: 1, denominator: 1 },
                      playing: true,
                      loop: true,
                    };
              await propose({
                schemaVersion: '1.4.0',
                descriptorPath: null,
                sourcePath: targetPath,
                skinId: skin.id,
                state,
                retarget: {
                  sourcePath,
                  sourceHash: sourceFile.hash,
                  targetHash: targetFile.hash,
                  profilePath,
                  profileHash: profileFile.hash,
                },
              });
            })
          }
        >
          预览重定向绑定 / 刷新修订
        </button>
      </div>
    </details>
  );
}
