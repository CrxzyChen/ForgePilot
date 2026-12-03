import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useRef, useState } from 'react';
import type { SceneDocument } from '../../contracts/scene-documents.ts';
import type { AnimationSocketBinding } from '../../animation/animation-socket-binding.ts';
import type { AnimationSource } from '../../contracts/animation-source.ts';

import { animationIdentity } from '../../engine-math/animation-math.ts';
const unwrap = <T,>(r: CommandResult<T>): T => {
  if (!r.ok) throw Error(r.error.message);
  return r.value;
};
export function SceneSocketEditor({
  scene,
  document,
  objectId,
  componentId,
  value,
  files,
  disabled,
  onChanged,
}: {
  scene: string;
  document: SceneDocument;
  objectId: string;
  componentId: string;
  value: unknown;
  files: string[];
  disabled: boolean;
  onChanged: () => Promise<void>;
}) {
  const saved = value as AnimationSocketBinding | undefined;
  const candidates = document.objects
    .filter((o) => o.id !== objectId && o.enabled !== false)
    .flatMap((o) =>
      o.components
        .filter(
          (c) =>
            c.enabled !== false &&
            c.type === 'render:mesh3d' &&
            c.data.animation,
        )
        .map((c) => ({
          object: o,
          component: c,
          key: JSON.stringify([o.id, c.id]),
        })),
    );
  const [ownerKey, setOwnerKey] = useState(
    saved ? JSON.stringify([saved.ownerObjectId, saved.ownerComponentId]) : '',
  );
  const [path, setPath] = useState(saved?.socketPath ?? ''),
    [socketId, setSocketId] = useState(saved?.socketId ?? '');
  const [matrix, setMatrix] = useState(
    saved?.localMatrix ?? animationIdentity(),
  );
  const [loaded, setLoaded] = useState<{
    key: string;
    sourceHash: string;
    socketHash: string;
    sockets: { id: string; boneId: string }[];
  } | null>(null);
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const running = useRef(false),
    api = window.aiGameStudio.workspace;
  const owner = candidates.find((c) => c.key === ownerKey),
    locked = disabled || busy || !!proposal;
  const key = JSON.stringify([ownerKey, path]);
  const run = async (action: () => Promise<void>) => {
    if (running.current || disabled) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(String(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const propose = async (binding: AnimationSocketBinding | null) => {
    setProposal(
      unwrap(
        await api.changeSets.propose({
          summary: binding ? '设置骨骼挂点' : '解除骨骼挂点',
          operations: [
            {
              command: 'scene.mesh.socket',
              input: { scene, objectId, componentId, socketBinding: binding },
            },
          ],
        }),
      ),
    );
  };
  return (
    <section
      className="directional-shadow-editor scene-socket-editor"
      aria-label="骨骼挂点绑定"
      aria-busy={busy}
    >
      <strong>骨骼挂点</strong>
      <p>{saved ? `已绑定 ${saved.socketId}` : '选择动画网格作为挂载对象。'}</p>
      <label className="component-field">
        <span>挂载对象</span>
        <select
          aria-label="挂点挂载对象"
          disabled={locked}
          value={ownerKey}
          onChange={(e) => {
            setOwnerKey(e.target.value);
            setLoaded(null);
          }}
        >
          <option value="">选择对象</option>
          {candidates.map((c) => (
            <option key={c.key} value={c.key}>
              {c.object.name} · {c.component.id}
            </option>
          ))}
        </select>
      </label>
      {!candidates.length && <p>场景中尚无可用的动画网格。</p>}
      <label className="component-field">
        <span>挂点资源</span>
        <select
          aria-label="挂点资源"
          disabled={locked}
          value={path}
          onChange={(e) => {
            setPath(e.target.value);
            setLoaded(null);
          }}
        >
          <option value="">选择挂点资源</option>
          {files
            .filter((p) =>
              /^animations\/sockets\/[a-z0-9][a-z0-9_-]*\.sockets\.json$/.test(
                p,
              ),
            )
            .map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
        </select>
      </label>
      <div className="model-part-actions">
        <button
          disabled={locked || !owner || !path}
          onClick={() =>
            void run(async () => {
              const animation = owner!.component.data.animation as {
                sourcePath: string;
                skinId: string;
              };
              const sourceFile = unwrap(
                  await api.readText(animation.sourcePath),
                ),
                socketFile = unwrap(await api.readText(path));
              const source = JSON.parse(sourceFile.source) as AnimationSource,
                skin = source.skins.find((s) => s.id === animation.skinId);
              if (!skin) throw Error('挂载对象的蒙皮不存在。');
              const sockets = (
                JSON.parse(socketFile.source).sockets as {
                  id: string;
                  boneId: string;
                  skeletonId: string;
                }[]
              ).filter((s) => s.skeletonId === skin.skeletonId);
              if (!sockets.length) throw Error('资源中没有属于该骨架的挂点。');
              setLoaded({
                key,
                sourceHash: sourceFile.hash,
                socketHash: socketFile.hash,
                sockets,
              });
              if (!sockets.some((s) => s.id === socketId))
                setSocketId(sockets[0].id);
            })
          }
        >
          读取骨骼挂点
        </button>
      </div>
      {loaded?.key === key && (
        <label className="component-field">
          <span>挂点</span>
          <select
            aria-label="骨骼挂点"
            disabled={locked}
            value={socketId}
            onChange={(e) => setSocketId(e.target.value)}
          >
            {loaded.sockets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id} · {s.boneId}
              </option>
            ))}
          </select>
        </label>
      )}
      {(['X', 'Y', 'Z'] as const).map((axis, i) => (
        <label className="component-field" key={axis}>
          <span>局部位置 {axis}</span>
          <input
            aria-label={`挂点局部位置 ${axis}`}
            type="number"
            step="0.1"
            disabled={locked}
            value={matrix[12 + i]}
            onChange={(e) => {
              const n = e.target.valueAsNumber;
              if (Number.isFinite(n)) {
                const next = [...matrix] as typeof matrix;
                next[12 + i] = n;
                setMatrix(next);
              }
            }}
          />
        </label>
      ))}
      {error && <p role="alert">{error}</p>}
      {proposal && (
        <output>
          {proposal.summary} · {proposal.status}
        </output>
      )}
      <div className="model-part-actions">
        {!proposal && (
          <>
            <button
              disabled={locked || !owner || loaded?.key !== key || !socketId}
              onClick={() =>
                void run(() =>
                  propose({
                    schemaVersion: '1.0.0',
                    ownerObjectId: owner!.object.id,
                    ownerComponentId: owner!.component.id,
                    socketPath: path,
                    sourceHash: loaded!.sourceHash,
                    socketHash: loaded!.socketHash,
                    socketId,
                    localMatrix: matrix,
                  }),
                )
              }
            >
              预览挂点绑定
            </button>
            <button
              disabled={locked || !saved}
              onClick={() => void run(() => propose(null))}
            >
              预览解除挂点
            </button>
          </>
        )}
        {proposal &&
          ['awaitingApproval', 'approved'].includes(proposal.status) && (
            <>
              <button
                disabled={disabled || busy}
                onClick={() =>
                  void run(async () => {
                    if (proposal.status === 'awaitingApproval')
                      setProposal(
                        unwrap(
                          await api.changeSets.requestApproval(
                            proposal.id,
                            proposal.operations.map((o) => o.id),
                          ),
                        ),
                      );
                    setProposal(
                      unwrap(await api.changeSets.apply(proposal.id)),
                    );
                    await onChanged();
                  })
                }
              >
                确认挂点变更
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
                取消挂点变更
              </button>
            </>
          )}
        {proposal?.status === 'applied' && (
          <>
            <button
              disabled={disabled || busy}
              onClick={() => setProposal(null)}
            >
              继续编辑挂点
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
              撤销挂点变更
            </button>
          </>
        )}
      </div>
    </section>
  );
}
