import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { parseAnimationNodeMachineBinding } from '../../resource-validation/animation-node-machine-binding-parser.js';
import { type AnimationNodeMachineBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationEventBinding } from '../../animation/animation-event-binding.ts';
import type { AnimationConstraintBinding } from '../../contracts/animation-bindings.ts';
import { useRef, useState } from 'react';
import { SceneAnimationPlayback } from './SceneAnimationPlayback.tsx';
import { SceneAnimationRetarget } from './SceneAnimationRetarget.tsx';
import { SceneAnimationMorph } from './SceneAnimationMorph.tsx';
import { SceneAnimationLod } from './SceneAnimationLod.tsx';
import { useAnimationQuery } from './use-animation-query.ts';
import { SceneAnimationMachineParameters } from './SceneAnimationMachineParameters.tsx';
import { SceneAnimationLayerParameters } from './SceneAnimationLayerParameters.tsx';
import { parseAnimationLayerBinding } from '../../resource-validation/animation-layer-binding-parser.js';
import { type AnimationLayerBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationLayerStack } from '../../animation/animation-layer-stack.ts';
import { parseAnimationSceneBinding } from '../../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationNodeBinding } from '../../resource-validation/animation-node-binding-parser.js';
import type { AnimationNodeBinding } from '../../contracts/animation-bindings.ts';
import { parseAnimationNodeLayerBinding } from '../../resource-validation/animation-node-layer-binding-parser.js';
import { type AnimationNodeLayerBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationSource } from '../../contracts/animation-source.ts';
import type { AnimationSceneBinding } from '../../contracts/animation-bindings.ts';

function unwrap<T>(result: CommandResult<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}
export function SceneAnimationEditor({
  scene,
  objectId,
  componentId,
  meshId,
  value,
  rootMotion,
  eventBinding,
  constraints,
  morph,
  animationLod,
  boneLod,
  files,
  disabled,
  onChanged,
}: {
  scene: string;
  objectId: string;
  componentId: string;
  meshId: string;
  value: unknown;
  rootMotion?: unknown;
  eventBinding?: unknown;
  constraints?: unknown;
  morph?: unknown;
  animationLod?: unknown;
  boneLod?: unknown;
  files: string[];
  disabled: boolean;
  onChanged: () => Promise<void>;
}) {
  const preparation = useAnimationQuery();
  const [path, setPath] = useState(''),
    [clip, setClip] = useState(''),
    [skin, setSkin] = useState('');
  const [machinePath, setMachinePath] = useState('');
  const savedEvents = eventBinding as AnimationEventBinding | undefined;
  const [eventPath, setEventPath] = useState(savedEvents?.eventPath ?? '');
  const savedConstraints = constraints as
    | AnimationConstraintBinding
    | undefined;
  const [constraintPath, setConstraintPath] = useState(
    savedConstraints?.constraintPath ?? '',
  );
  const constraintPaths = files.filter((file) =>
    /^animations\/constraints\/[a-z0-9][a-z0-9_-]*\.constraints\.json$/.test(
      file,
    ),
  );
  const eventPaths = files.filter((file) =>
    /^animations\/events\/[a-z0-9][a-z0-9_-]*\.events\.json$/.test(file),
  );
  const [source, setSource] = useState<AnimationSource | null>(null);
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const running = useRef(false),
    api = window.aiGameStudio.workspace;
  const sourcePaths = files.filter((file) =>
    /^animations\/[a-f0-9]{64}\.animation\.json$/.test(file),
  );
  const machinePaths = files.filter((file) =>
    /^animations\/machines\/[a-z0-9][a-z0-9_-]*\.machine\.json$/.test(file),
  );
  const locked = disabled || busy || !!proposal;
  const binding =
    (value as { schemaVersion?: unknown } | undefined)?.schemaVersion ===
    '1.2.0'
      ? parseAnimationLayerBinding(value)
      : (value as { schemaVersion?: string })?.schemaVersion === '1.6.0'
        ? parseAnimationNodeLayerBinding(value)
        : (value as { schemaVersion?: string })?.schemaVersion === '1.7.0'
          ? parseAnimationNodeMachineBinding(value)
          : (value as { schemaVersion?: string })?.schemaVersion === '1.5.0'
            ? parseAnimationNodeBinding(value)
            : parseAnimationSceneBinding(value);
  const nodeSelected = source?.meshes?.some((m) => m.id === skin) ?? false;
  const layerPaths = files.filter((file) =>
    /^animations\/layers\/[a-z0-9][a-z0-9_-]*\.layers\.json$/.test(file),
  );
  const eventProposal = proposal?.operations.some(
    (operation) => operation.command === 'scene.mesh.events',
  );
  const morphProposal = proposal?.operations.some(
    (o) => o.command === 'scene.mesh.morph',
  );
  const constraintProposal = proposal?.operations.some(
    (o) => o.command === 'scene.mesh.constraints',
  );
  const rootProposal = proposal?.operations.some(
    (operation) => operation.command === 'scene.mesh.root_motion',
  );
  const lodProposal = proposal?.operations.some((operation) =>
    ['scene.mesh.animation_lod', 'scene.mesh.bone_lod'].includes(
      operation.command,
    ),
  );
  const playbackProposal = proposal?.operations.some(
    (operation) => operation.command === 'scene.animation.control',
  );
  const run = async (action: () => Promise<void>) => {
    if (running.current || disabled) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const propose = async (
    animation:
      | AnimationSceneBinding
      | AnimationLayerBinding
      | AnimationNodeLayerBinding
      | AnimationNodeMachineBinding
      | AnimationNodeBinding
      | null,
  ) => {
    setProposal(
      unwrap(
        await api.changeSets.propose({
          summary: animation ? '绑定场景动画' : '移除场景动画',
          operations: [
            {
              command: 'scene.mesh.animation',
              input: { scene, objectId, componentId, animation },
            },
          ],
        }),
      ),
    );
  };
  return (
    <section
      className="directional-shadow-editor scene-animation-editor"
      aria-label="场景动画绑定"
      aria-busy={busy}
    >
      <strong>模型动画</strong>
      {preparation.phase && (
        <div className="model-part-actions">
          <output>{preparation.phase}</output>
          <button
            disabled={preparation.cancelling}
            onClick={() => void preparation.cancel()}
          >
            取消审批准备
          </button>
        </div>
      )}
      <p>
        {value ? '此网格已有动画绑定。' : '先选择已发布模型，再绑定对应动画。'}
      </p>
      {binding &&
        binding.schemaVersion !== '1.5.0' &&
        binding.schemaVersion !== '1.6.0' &&
        binding.schemaVersion !== '1.7.0' && (
          <p>{rootMotion ? '根运动已启用' : '根运动未启用'}</p>
        )}
      {binding && (
        <SceneAnimationLod
          scene={scene}
          objectId={objectId}
          componentId={componentId}
          binding={binding}
          animationLod={animationLod}
          boneLod={boneLod}
          rootMotion={rootMotion}
          constraints={constraints}
          morph={morph}
          files={files}
          locked={locked}
          run={run}
          propose={setProposal}
        />
      )}
      {binding && (
        <SceneAnimationMorph
          scene={scene}
          objectId={objectId}
          componentId={componentId}
          binding={binding}
          value={morph}
          files={files}
          locked={locked}
          run={run}
          propose={setProposal}
        />
      )}
      {binding?.schemaVersion !== '1.5.0' &&
        binding?.schemaVersion !== '1.6.0' &&
        binding?.schemaVersion !== '1.7.0' && (
          <SceneAnimationRetarget
            binding={
              binding?.schemaVersion === '1.2.0' ? null : (binding ?? null)
            }
            meshId={meshId}
            files={files}
            locked={locked}
            run={run}
            propose={propose}
          />
        )}
      {binding &&
        binding.schemaVersion !== '1.5.0' &&
        binding.schemaVersion !== '1.6.0' &&
        binding.schemaVersion !== '1.7.0' && (
          <div aria-label="场景 IK 约束绑定">
            <p>{savedConstraints ? '已绑定 IK 约束' : '尚未绑定 IK 约束'}</p>
            <label className="component-field">
              <span>约束文件</span>
              <select
                aria-label="场景约束文件"
                value={constraintPath}
                disabled={locked}
                onChange={(e) => setConstraintPath(e.target.value)}
              >
                <option value="">选择约束文件</option>
                {constraintPaths.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <div className="model-part-actions">
              <button
                disabled={locked || !constraintPath}
                onClick={() =>
                  void run(async () => {
                    const sourceFile = unwrap(
                      await api.readText(binding.sourcePath),
                    );
                    const file = unwrap(await api.readText(constraintPath));
                    const next: AnimationConstraintBinding = {
                      schemaVersion: '1.0.0',
                      sourceHash: sourceFile.hash,
                      constraintPath,
                      constraintHash: file.hash,
                      overrides:
                        savedConstraints?.constraintPath === constraintPath
                          ? savedConstraints.overrides
                          : [],
                    };
                    setProposal(
                      unwrap(
                        await api.changeSets.propose({
                          summary: '绑定或刷新场景 IK 约束',
                          operations: [
                            {
                              command: 'scene.mesh.constraints',
                              input: {
                                scene,
                                objectId,
                                componentId,
                                constraints: next,
                              },
                            },
                          ],
                        }),
                      ),
                    );
                  })
                }
              >
                预览约束绑定 / 刷新修订
              </button>
              <button
                disabled={locked || !savedConstraints}
                onClick={() =>
                  void run(async () => {
                    setProposal(
                      unwrap(
                        await api.changeSets.propose({
                          summary: '解除场景 IK 约束',
                          operations: [
                            {
                              command: 'scene.mesh.constraints',
                              input: {
                                scene,
                                objectId,
                                componentId,
                                constraints: null,
                              },
                            },
                          ],
                        }),
                      ),
                    );
                  })
                }
              >
                解除约束绑定
              </button>
            </div>
          </div>
        )}
      {binding &&
        binding.schemaVersion !== '1.5.0' &&
        binding.schemaVersion !== '1.6.0' &&
        binding.schemaVersion !== '1.7.0' && (
          <div className="model-part-actions">
            <button
              disabled={locked}
              onClick={() =>
                void run(async () => {
                  let next: unknown = null;
                  if (!rootMotion) {
                    const file = unwrap(await api.readText(binding.sourcePath));
                    const source = JSON.parse(file.source) as AnimationSource;
                    const skin = source.skins.find(
                      (item) => item.id === binding.skinId,
                    );
                    const roots = source.skeletons
                      .find((item) => item.id === skin?.skeletonId)
                      ?.bones.filter((bone) => bone.parentId === null);
                    if (roots?.length !== 1)
                      throw new Error('根运动需要唯一的根骨骼。');
                    next = {
                      schemaVersion: '1.0.0',
                      sourceHash: file.hash,
                      target: { kind: 'bone', id: roots[0].id },
                    };
                  }
                  setProposal(
                    unwrap(
                      await api.changeSets.propose({
                        summary: rootMotion ? '关闭根运动' : '启用根运动',
                        operations: [
                          {
                            command: 'scene.mesh.root_motion',
                            input: {
                              scene,
                              objectId,
                              componentId,
                              rootMotion: next,
                            },
                          },
                        ],
                      }),
                    ),
                  );
                })
              }
            >
              {rootMotion ? '预览关闭根运动' : '预览启用根运动'}
            </button>
          </div>
        )}
      {binding &&
        binding.schemaVersion !== '1.5.0' &&
        binding.schemaVersion !== '1.6.0' &&
        binding.schemaVersion !== '1.7.0' && (
          <>
            <p>
              {savedEvents
                ? `动画事件：${savedEvents.eventPath}`
                : '尚未绑定动画事件。'}
            </p>
            <label className="component-field">
              <span>事件资源</span>
              <select
                aria-label="动画事件资源"
                value={eventPath}
                disabled={locked}
                onChange={(event) => setEventPath(event.target.value)}
              >
                <option value="">选择动画事件资源</option>
                {eventPaths.map((file) => (
                  <option key={file} value={file}>
                    {file}
                  </option>
                ))}
              </select>
            </label>
            {eventPaths.length === 0 && <p>项目中暂无动画事件资源。</p>}
            <div className="model-part-actions">
              <button
                disabled={locked || !eventPaths.includes(eventPath)}
                onClick={() =>
                  void run(async () => {
                    const sourceFile = unwrap(
                      await api.readText(binding.sourcePath),
                    );
                    const eventsFile = unwrap(await api.readText(eventPath));
                    const eventSourceFile =
                      binding.schemaVersion === '1.4.0'
                        ? unwrap(
                            await api.readText(binding.retarget.sourcePath),
                          )
                        : sourceFile;
                    setProposal(
                      unwrap(
                        await api.changeSets.propose({
                          summary: '绑定动画事件',
                          operations: [
                            {
                              command: 'scene.mesh.events',
                              input: {
                                scene,
                                objectId,
                                componentId,
                                eventBinding: {
                                  schemaVersion: '1.0.0',
                                  eventPath,
                                  sourceHash: eventSourceFile.hash,
                                  eventHash: eventsFile.hash,
                                },
                              },
                            },
                          ],
                        }),
                      ),
                    );
                  })
                }
              >
                预览事件绑定
              </button>
              <button
                disabled={locked || !savedEvents}
                onClick={() =>
                  void run(async () =>
                    setProposal(
                      unwrap(
                        await api.changeSets.propose({
                          summary: '移除动画事件',
                          operations: [
                            {
                              command: 'scene.mesh.events',
                              input: {
                                scene,
                                objectId,
                                componentId,
                                eventBinding: null,
                              },
                            },
                          ],
                        }),
                      ),
                    ),
                  )
                }
              >
                预览移除事件
              </button>
            </div>
          </>
        )}
      {(binding?.schemaVersion === '1.2.0' ||
        binding?.schemaVersion === '1.6.0') && (
        <SceneAnimationLayerParameters
          key={JSON.stringify(binding.layerStack.state)}
          binding={binding}
          disabled={locked}
          onPreview={(next) => void run(() => propose(next))}
          onControl={(control) =>
            void run(async () =>
              setProposal(
                unwrap(
                  await api.changeSets.propose({
                    summary: '修改层栈播放设置',
                    operations: [
                      {
                        command: 'scene.animation.control',
                        input: {
                          scene,
                          objectId,
                          componentId,
                          tick: binding.layerStack.state.tick,
                          control,
                        },
                      },
                    ],
                  }),
                ),
              ),
            )
          }
        />
      )}
      {binding &&
        binding.schemaVersion !== '1.2.0' &&
        binding.schemaVersion !== '1.6.0' &&
        binding.machine && (
          <SceneAnimationMachineParameters
            key={JSON.stringify(
              binding.schemaVersion === '1.7.0'
                ? binding.machine
                : binding.machine.checkpoint,
            )}
            binding={binding}
            disabled={locked}
            onPreview={(next) => void run(() => propose(next))}
          />
        )}
      {binding &&
        binding.schemaVersion !== '1.2.0' &&
        binding.schemaVersion !== '1.6.0' &&
        binding.schemaVersion !== '1.7.0' &&
        !binding.machine && (
          <SceneAnimationPlayback
            key={JSON.stringify(binding.state)}
            binding={binding}
            disabled={locked}
            onLoop={() =>
              void run(() =>
                propose({
                  ...binding,
                  state: { ...binding.state, loop: !binding.state.loop },
                }),
              )
            }
            onControl={(control) =>
              void run(async () => {
                setProposal(
                  unwrap(
                    await api.changeSets.propose({
                      summary: '修改实例播放设置',
                      operations: [
                        {
                          command: 'scene.animation.control',
                          input: {
                            scene,
                            objectId,
                            componentId,
                            tick: binding.state.anchorTick,
                            control,
                          },
                        },
                      ],
                    }),
                  ),
                );
              })
            }
          />
        )}
      <label className="component-field">
        <span>动画源</span>
        <select
          aria-label="绑定动画源"
          value={path}
          disabled={locked}
          onChange={(event) => {
            setPath(event.target.value);
            setSource(null);
            setClip('');
            setSkin('');
            setMachinePath('');
            setError('');
          }}
        >
          <option value="">选择已导入动画</option>
          {sourcePaths.map((file) => (
            <option key={file} value={file}>
              {file}
            </option>
          ))}
        </select>
      </label>
      {!sourcePaths.length && (
        <p>尚无标准导入动画源，请先使用“导入动画 GLB”。</p>
      )}
      {!proposal && (
        <button
          className="model-binding-entry"
          disabled={locked || !path || !meshId}
          onClick={() =>
            void run(async () => {
              const read = unwrap(await api.readText(path));
              const data = unwrap(
                await api.execute('animation.query', {
                  path,
                  expectedSourceHash: read.hash,
                }),
              ).data as { source: AnimationSource };
              const skins = [
                ...data.source.skins,
                ...(data.source.meshes ?? []),
              ].filter((item) => item.meshResourceId === meshId);
              if (!skins.length)
                throw new Error(
                  '动画网格不匹配当前模型，请先绑定对应的已发布模型。',
                );
              if (!data.source.clips.length)
                throw new Error('该动画源没有可播放片段。');
              setSource(data.source);
              setSkin(skins[0].id);
              setMachinePath('');
              setClip(data.source.clips[0].id);
            })
          }
        >
          读取可绑定片段
        </button>
      )}
      {source && (
        <>
          <label className="component-field">
            <span>控制方式</span>
            <select
              aria-label="绑定动画状态机"
              value={machinePath}
              disabled={locked}
              onChange={(e) => setMachinePath(e.target.value)}
            >
              <option value="">单片段播放</option>
              {machinePaths.map((file) => (
                <option key={file} value={file}>
                  {file}
                </option>
              ))}
              <optgroup label="动画层栈">
                {layerPaths.map((file) => (
                  <option key={file} value={file}>
                    {file}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          {!machinePath && (
            <>
              <label className="component-field">
                <span>片段</span>
                <select
                  aria-label="绑定动画片段"
                  value={clip}
                  disabled={locked}
                  onChange={(event) => setClip(event.target.value)}
                >
                  {source.clips.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.id}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label className="component-field">
            <span>网格绑定</span>
            <select
              aria-label="绑定动画蒙皮"
              value={skin}
              disabled={locked}
              onChange={(event) => {
                setSkin(event.target.value);
                if (source.meshes?.some((m) => m.id === event.target.value))
                  setMachinePath('');
              }}
            >
              {[...source.skins, ...(source.meshes ?? [])]
                .filter((item) => item.meshResourceId === meshId)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id}
                  </option>
                ))}
            </select>
          </label>
          <p>
            {machinePath.startsWith('animations/layers/')
              ? '按层栈定义初始化片段，参数初值为 0，绑定后可调整。'
              : machinePath
                ? '从状态机入口开始；脚本参数驱动过渡。'
                : '从起点循环播放；脚本可暂停、定位和调整速度。'}
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {proposal && (
        <output>
          {proposal.status === 'applied'
            ? '场景动画已保存。'
            : '动画变更已预览，确认后保存。'}
        </output>
      )}
      <div className="model-part-actions">
        {!proposal && (
          <>
            <button
              disabled={locked || !source || !clip || !skin}
              onClick={() =>
                void run(async () => {
                  if (!source) return;
                  const key = path.slice(
                    'animations/'.length,
                    '.animation.json'.length * -1,
                  );
                  const descriptorPath = `models/imports/animation-${key.slice(0, 32)}/animation.import.json`;
                  const descriptor = JSON.parse(
                    unwrap(await api.readText(descriptorPath)).source,
                  );
                  if (
                    descriptor.kind !== 'animation-import-snapshot' ||
                    descriptor.animationId !== source.animationId
                  )
                    throw new Error('导入记录与动画源不一致，请重新检查。');
                  const settings = JSON.parse(
                    unwrap(await api.readText('settings/project.json')).source,
                  );
                  if (nodeSelected && !machinePath) {
                    await propose({
                      schemaVersion: '1.5.0',
                      descriptorPath: null,
                      sourcePath: path,
                      meshBindingId: skin,
                      state: {
                        schemaVersion: '1.0.0',
                        instanceId: `animation-instance:${crypto.randomUUID()}`,
                        animationId: source.animationId,
                        clipId: clip,
                        simulationTicksPerSecond: settings.tickRate,
                        anchorTick: 0,
                        positionTick: 0,
                        speed: { numerator: 1, denominator: 1 },
                        playing: true,
                        loop: true,
                      },
                    });
                    return;
                  }
                  if (machinePath.startsWith('animations/layers/')) {
                    const sourceFile = unwrap(await api.readText(path)),
                      stackFile = unwrap(await api.readText(machinePath));
                    const definition = JSON.parse(
                      stackFile.source,
                    ) as AnimationLayerStack;
                    const parameters: Record<string, number> = {},
                      playbacks: AnimationLayerBinding['layerStack']['state']['playbacks'] =
                        {};
                    for (const tree of definition.trees)
                      for (const node of tree.nodes) {
                        if (node.kind === 'blend1d')
                          parameters[node.parameterId] = 0;
                        else {
                          if (
                            node.playback.simulationTicksPerSecond !==
                            settings.tickRate
                          )
                            throw new Error(
                              '层栈片段时钟与项目模拟频率不一致。',
                            );
                          playbacks[node.playback.instanceId] = structuredClone(
                            node.playback,
                          );
                        }
                      }
                    for (const layer of definition.layers)
                      if (typeof layer.weight !== 'number')
                        parameters[layer.weight.parameterId] = 0;
                    unwrap(
                      await api.execute('animation.layer_stack.sample', {
                        path,
                        expectedSourceHash: sourceFile.hash,
                        stackPath: machinePath,
                        expectedStackHash: stackFile.hash,
                        simulationTick: 0,
                        parameters,
                      }),
                    );
                    await propose({
                      ...(nodeSelected
                        ? {
                            schemaVersion: '1.6.0' as const,
                            descriptorPath: null,
                            meshBindingId: skin,
                          }
                        : {
                            schemaVersion: '1.2.0' as const,
                            descriptorPath,
                            skinId: skin,
                          }),
                      sourcePath: path,
                      layerStack: {
                        path: machinePath,
                        sourceHash: sourceFile.hash,
                        stackHash: stackFile.hash,
                        state: {
                          schemaVersion: '1.0.0',
                          instanceId: `animation-instance:${crypto.randomUUID()}`,
                          stackId: definition.id,
                          tick: 0,
                          parameters,
                          playbacks,
                        },
                      },
                    });
                    return;
                  }
                  if (machinePath) {
                    const sourceFile = unwrap(await api.readText(path));
                    const machineFile = unwrap(await api.readText(machinePath));
                    const sampled = unwrap(
                      await api.execute('animation.machine.sample', {
                        path,
                        expectedSourceHash: sourceFile.hash,
                        machinePath,
                        expectedMachineHash: machineFile.hash,
                        simulationTick: 0,
                        simulationTicksPerSecond: settings.tickRate,
                        instanceId: `animation-instance:${crypto.randomUUID()}`,
                        checkpoint: null,
                      }),
                    ).data as {
                      checkpoint: NonNullable<
                        AnimationSceneBinding['machine']
                      >['checkpoint'];
                    };
                    await propose(
                      nodeSelected
                        ? {
                            schemaVersion: '1.7.0',
                            descriptorPath: null,
                            sourcePath: path,
                            meshBindingId: skin,
                            machine: {
                              path: machinePath,
                              ...sampled.checkpoint,
                            },
                          }
                        : {
                            schemaVersion: '1.1.0',
                            descriptorPath,
                            sourcePath: path,
                            skinId: skin,
                            state: sampled.checkpoint.state.playback,
                            machine: {
                              path: machinePath,
                              checkpoint: sampled.checkpoint,
                            },
                          },
                    );
                    return;
                  }
                  await propose({
                    schemaVersion: '1.0.0',
                    descriptorPath,
                    sourcePath: path,
                    skinId: skin,
                    state: {
                      schemaVersion: '1.0.0',
                      instanceId: `animation-instance:${crypto.randomUUID()}`,
                      animationId: source.animationId,
                      clipId: clip,
                      simulationTicksPerSecond: settings.tickRate,
                      anchorTick: 0,
                      positionTick: 0,
                      speed: { numerator: 1, denominator: 1 },
                      playing: true,
                      loop: true,
                    },
                  });
                })
              }
            >
              预览动画绑定
            </button>
            <button
              disabled={locked || !value}
              onClick={() => void run(() => propose(null))}
            >
              移除动画绑定
            </button>
          </>
        )}
        {(proposal?.status === 'awaitingApproval' ||
          proposal?.status === 'approved') && (
          <>
            <button
              disabled={disabled || busy}
              onClick={() =>
                void run(async () => {
                  if (proposal.status === 'awaitingApproval')
                    setProposal(
                      unwrap(
                        await preparation.approve(
                          proposal.id,
                          proposal.operations.map((operation) => operation.id),
                          setProposal,
                        ),
                      ),
                    );
                  setProposal(unwrap(await api.changeSets.apply(proposal.id)));
                  await onChanged();
                })
              }
            >
              {lodProposal
                ? '确认 LOD 设置'
                : morphProposal
                  ? '确认变形绑定'
                  : constraintProposal
                    ? '确认约束绑定'
                    : eventProposal
                      ? '确认事件绑定'
                      : rootProposal
                        ? '确认根运动设置'
                        : playbackProposal
                          ? '确认播放设置'
                          : '确认动画绑定'}
            </button>
            <button
              disabled={disabled || busy}
              onClick={() =>
                void run(async () => {
                  unwrap(await api.changeSets.reject(proposal.id));
                  setProposal(null);
                })
              }
            >
              {lodProposal
                ? '取消 LOD 设置'
                : morphProposal
                  ? '取消变形绑定'
                  : constraintProposal
                    ? '取消约束绑定'
                    : eventProposal
                      ? '取消事件绑定'
                      : rootProposal
                        ? '取消根运动设置'
                        : playbackProposal
                          ? '取消播放设置'
                          : '取消动画绑定'}
            </button>
          </>
        )}
        {proposal?.status === 'applied' && (
          <>
            <button
              disabled={disabled || busy}
              onClick={() => setProposal(null)}
            >
              {lodProposal
                ? '继续编辑 LOD'
                : morphProposal
                  ? '继续编辑变形绑定'
                  : constraintProposal
                    ? '继续编辑约束绑定'
                    : eventProposal
                      ? '继续编辑事件绑定'
                      : rootProposal
                        ? '继续编辑根运动设置'
                        : playbackProposal
                          ? '继续编辑播放设置'
                          : '继续编辑动画绑定'}
            </button>
            <button
              disabled={disabled || busy}
              onClick={() =>
                void run(async () => {
                  unwrap(await api.changeSets.rollback(proposal.id));
                  setProposal(null);
                  await onChanged();
                })
              }
            >
              {lodProposal
                ? '撤销 LOD 设置'
                : morphProposal
                  ? '撤销变形绑定'
                  : constraintProposal
                    ? '撤销约束绑定'
                    : eventProposal
                      ? '撤销事件绑定'
                      : rootProposal
                        ? '撤销根运动设置'
                        : playbackProposal
                          ? '撤销播放设置'
                          : '撤销动画绑定'}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
