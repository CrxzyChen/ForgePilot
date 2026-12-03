import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useState } from 'react';
import type { AnimationSceneBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationLayerBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationMorphBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationMorphRetargetBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationSource } from '../../contracts/animation-source.ts';

const unwrap = <T,>(result: CommandResult<T>) => {
  if (!result.ok) throw Error(result.error.message);
  return result.value;
};
export function SceneAnimationMorph({
  scene,
  objectId,
  componentId,
  binding,
  value,
  files,
  locked,
  run,
  propose,
}: {
  scene: string;
  objectId: string;
  componentId: string;
  binding:
    | AnimationSceneBinding
    | AnimationLayerBinding
    | import('../../contracts/animation-bindings.ts').AnimationNodeLayerBinding
    | import('../../contracts/animation-bindings.ts').AnimationNodeMachineBinding
    | import('../../contracts/animation-bindings.ts').AnimationNodeBinding;
  value: unknown;
  files: string[];
  locked: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  propose: (proposal: StudioChangeSet) => void;
}) {
  const saved = value as
    | AnimationMorphBinding
    | AnimationMorphRetargetBinding
    | undefined;
  const [path, setPath] = useState(saved?.morphPath ?? '');
  const [donorPath, setDonorPath] = useState(
    saved?.schemaVersion === '1.1.0' ? saved.retarget.morphPath : '',
  );
  const [profilePath, setProfilePath] = useState(
    saved?.schemaVersion === '1.1.0' ? saved.retarget.profilePath : '',
  );
  const retargeted = binding.schemaVersion === '1.4.0';
  const api = window.aiGameStudio.workspace;
  const submit = async (
    morph: AnimationMorphBinding | AnimationMorphRetargetBinding | null,
  ) => {
    propose(
      unwrap(
        await api.changeSets.propose({
          summary: morph ? '绑定或刷新场景变形资源' : '解除场景变形资源',
          operations: [
            {
              command: 'scene.mesh.morph',
              input: { scene, objectId, componentId, morph },
            },
          ],
        }),
      ),
    );
  };
  return (
    <div className="directional-shadow-editor" aria-label="场景变形绑定">
      <p>{saved ? '已绑定变形资源' : '尚未绑定变形资源'}</p>
      <label className="component-field">
        <span>变形文件</span>
        <select
          aria-label="场景变形文件"
          value={path}
          disabled={locked}
          onChange={(e) => setPath(e.target.value)}
        >
          <option value="">选择变形文件</option>
          {files
            .filter((p) =>
              /^animations\/morphs\/[a-z0-9][a-z0-9_-]*\.morph\.json$/.test(p),
            )
            .map((p) => (
              <option key={p}>{p}</option>
            ))}
        </select>
      </label>
      {retargeted && (
        <>
          <p>表情沿用动作源的播放时间，映射到当前模型的变形目标。</p>
          {(
            [
              [
                '源表情文件',
                donorPath,
                setDonorPath,
                files.filter((p) =>
                  /^animations\/morphs\/[a-z0-9][a-z0-9_-]*\.morph\.json$/.test(
                    p,
                  ),
                ),
              ],
              [
                '表情映射配置',
                profilePath,
                setProfilePath,
                files.filter((p) =>
                  /^animations\/morph-retarget\/[a-z0-9][a-z0-9_-]*\.morph-retarget\.json$/.test(
                    p,
                  ),
                ),
              ],
            ] as const
          ).map(([label, selected, setSelected, paths]) => (
            <label key={label} className="component-field">
              <span>{label}</span>
              <select
                aria-label={label}
                value={selected}
                disabled={locked}
                onChange={(e) => setSelected(e.target.value)}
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
        </>
      )}
      <div className="model-part-actions">
        <button
          disabled={
            locked || !path || (retargeted && (!donorPath || !profilePath))
          }
          onClick={() =>
            void run(async () => {
              const source = unwrap(await api.readText(binding.sourcePath));
              const file = unwrap(await api.readText(path));
              const dependencies = unwrap(
                await api.execute('animation.dependencies', {
                  path: binding.sourcePath,
                  expectedSourceHash: source.hash,
                }),
              ).data as {
                meshes: { skinId: string; sourceHash: string }[];
                nodeMeshes?: { meshBindingId: string; sourceHash: string }[];
              };
              const mesh =
                binding.schemaVersion === '1.5.0' ||
                binding.schemaVersion === '1.6.0' ||
                binding.schemaVersion === '1.7.0'
                  ? dependencies.nodeMeshes?.find(
                      (m) => m.meshBindingId === binding.meshBindingId,
                    )
                  : dependencies.meshes.find(
                      (m) => m.skinId === binding.skinId,
                    );
              if (!mesh) throw Error('当前动画没有匹配的网格模型。');
              const target: AnimationMorphBinding = {
                schemaVersion: '1.0.0',
                morphPath: path,
                morphHash: file.hash,
                sourceHash: source.hash,
                modelHash: mesh.sourceHash,
                weights: saved?.morphPath === path ? saved.weights : {},
              };
              if (binding.schemaVersion !== '1.4.0') return submit(target);
              const donorSource = unwrap(
                await api.readText(binding.retarget.sourcePath),
              );
              const donorMorph = unwrap(await api.readText(donorPath));
              const profile = unwrap(await api.readText(profilePath));
              const boneProfile = JSON.parse(
                unwrap(await api.readText(binding.retarget.profilePath)).source,
              );
              const definition = JSON.parse(donorMorph.source);
              const sourceDefinition = JSON.parse(
                donorSource.source,
              ) as AnimationSource;
              const skins = sourceDefinition.skins.filter(
                (s) =>
                  s.meshResourceId === definition.meshResourceId &&
                  s.meshPartId === definition.meshPartId &&
                  s.skeletonId === boneProfile.sourceSkeletonId,
              );
              const skin =
                skins.length === 1
                  ? skins[0]
                  : saved?.schemaVersion === '1.1.0'
                    ? skins.find((s) => s.id === saved.retarget.skinId)
                    : undefined;
              if (!skin) throw Error('源表情须对应动作源中唯一的蒙皮模型。');
              const donorDependencies = unwrap(
                await api.execute('animation.dependencies', {
                  path: binding.retarget.sourcePath,
                  expectedSourceHash: donorSource.hash,
                }),
              ).data as {
                meshes: {
                  skinId: string;
                  sourcePath: string;
                  sourceHash: string;
                }[];
              };
              const donorModel = donorDependencies.meshes.find(
                (m) => m.skinId === skin.id,
              );
              if (!donorModel) throw Error('源表情没有匹配的模型资源。');
              await submit({
                ...target,
                schemaVersion: '1.1.0',
                retarget: {
                  sourcePath: binding.retarget.sourcePath,
                  sourceHash: donorSource.hash,
                  skinId: skin.id,
                  modelPath: donorModel.sourcePath,
                  modelHash: donorModel.sourceHash,
                  morphPath: donorPath,
                  morphHash: donorMorph.hash,
                  profilePath,
                  profileHash: profile.hash,
                },
              });
            })
          }
        >
          预览变形绑定 / 刷新版本
        </button>
        <button
          disabled={locked || !saved}
          onClick={() => void run(() => submit(null))}
        >
          解除变形绑定
        </button>
      </div>
      <p>资源编辑后需预览并确认刷新；同一资源的实例权重覆盖会保留。</p>
    </div>
  );
}
