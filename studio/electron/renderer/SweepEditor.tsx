import { useRef, useState } from 'react';
import { validateSweep, type SweepGeometry } from '../../model/model-sweep.ts';
import type { SweepPathSelection } from '../../model/control-selection.ts';

export function SweepEditor({
  partId,
  geometry,
  disabled,
  onEdit,
  pathSelection,
  onPathSelect,
}: {
  partId: string;
  geometry: SweepGeometry;
  disabled: boolean;
  onEdit: (operations: unknown[]) => Promise<boolean>;
  pathSelection?: SweepPathSelection | null;
  onPathSelect?: (selection: SweepPathSelection) => void;
}) {
  const [draft, setDraft] = useState(() => structuredClone(geometry));
  const [localNodeId, setLocalNode] = useState(geometry.path[0].id),
    [pointId, setPoint] = useState(geometry.profile[0].id);
  const nodeId =
    pathSelection?.partId === partId ? pathSelection.nodeId : localNodeId;
  function setNode(nodeId: string) {
    setLocalNode(nodeId);
    onPathSelect?.({ partId, nodeId });
  }
  const [newId, setNewId] = useState('path:new');
  const [newPointId, setNewPointId] = useState('point:new');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const pending = useRef(false);
  const node = draft.path.find((p) => p.id === nodeId),
    point = draft.profile.find((p) => p.id === pointId);
  const locked = disabled || busy;
  const validId = (id: string) =>
    id.length <= 160 && /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(id);
  const newNodeValid =
    validId(newId) && !draft.path.some((p) => p.id === newId);
  const newPointValid =
    validId(newPointId) && !draft.profile.some((p) => p.id === newPointId);
  const selectedSeam = draft.uvMapping?.seamPointId === pointId;
  function edit(update: (copy: SweepGeometry) => void) {
    setDraft((old) => {
      const copy = structuredClone(old);
      update(copy);
      return copy;
    });
    setError('');
  }
  function numeric(label: string, value: number, change: (n: number) => void) {
    return (
      <label key={label}>
        {label}
        <input
          aria-label={`扫掠 ${label}`}
          type="number"
          step="any"
          value={Number.isFinite(value) ? value : ''}
          disabled={locked}
          onChange={(e) =>
            change(e.target.value.trim() === '' ? NaN : Number(e.target.value))
          }
        />
      </label>
    );
  }
  async function submit() {
    if (locked || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const candidate = validateSweep(draft);
      if (
        !(await onEdit([
          { kind: 'part.update', partId, patch: { geometry: candidate } },
        ]))
      )
        setError('扫掠未应用，请查看模型诊断。');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="control-mesh-vertices" aria-label="路径扫掠编辑">
      <h4>路径扫掠</h4>
      <p>
        局部坐标，截面逆时针；路径与截面独立保存。最多 128
        个采样截面。急转弯、过大厚度仍可能自交，请多角度检查。
      </p>
      <form
        aria-label="扫掠参数"
        aria-busy={busy}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label>
          路径节点
          <select
            aria-label="扫掠路径节点"
            disabled={locked}
            value={nodeId}
            onChange={(e) => setNode(e.target.value)}
          >
            {!node && <option value={nodeId}>节点已失效，请重新选择</option>}
            {draft.path.map((p) => (
              <option key={p.id}>{p.id}</option>
            ))}
          </select>
        </label>
        {node && (
          <>
            {node.position.map((n, i) =>
              numeric(`路径 ${'XYZ'[i]}`, n, (v) =>
                edit((g) => {
                  g.path.find((p) => p.id === nodeId)!.position[i] = v;
                }),
              ),
            )}
            {node.scale.map((n, i) =>
              numeric(`截面缩放 ${'UV'[i]}`, n, (v) =>
                edit((g) => {
                  g.path.find((p) => p.id === nodeId)!.scale[i] = v;
                }),
              ),
            )}
            {numeric('扭转（弧度）', node.roll, (v) =>
              edit((g) => {
                g.path.find((p) => p.id === nodeId)!.roll = v;
              }),
            )}
          </>
        )}
        <label>
          新节点 ID
          <input
            aria-label="扫掠新节点 ID"
            value={newId}
            disabled={locked}
            onChange={(e) => setNewId(e.target.value)}
          />
        </label>
        <button
          type="button"
          disabled={
            locked ||
            !node ||
            draft.path.at(-1)?.id === nodeId ||
            !newNodeValid ||
            draft.path.length * draft.steps + 1 > 128
          }
          onClick={() =>
            edit((g) => {
              const index = g.path.findIndex((p) => p.id === nodeId),
                a = g.path[index],
                b = g.path[index + 1];
              g.path.splice(index + 1, 0, {
                id: newId,
                position: a.position.map((n, i) => (n + b.position[i]) / 2) as [
                  number,
                  number,
                  number,
                ],
                scale: a.scale.map((n, i) => (n + b.scale[i]) / 2) as [
                  number,
                  number,
                ],
                roll: (a.roll + b.roll) / 2,
              });
            })
          }
        >
          在后方插入中点
        </button>
        <button
          type="button"
          disabled={locked || draft.path.length <= 2}
          onClick={() => {
            edit((g) => {
              g.path = g.path.filter((p) => p.id !== nodeId);
            });
            setNode(draft.path.find((p) => p.id !== nodeId)!.id);
          }}
        >
          删除路径节点
        </button>
        <label>
          截面点
          <select
            aria-label="扫掠截面点"
            disabled={locked}
            value={pointId}
            onChange={(e) => setPoint(e.target.value)}
          >
            {draft.profile.map((p) => (
              <option key={p.id}>{p.id}</option>
            ))}
          </select>
        </label>
        {point?.position.map((n, i) =>
          numeric(`截面 ${'UV'[i]}`, n, (v) =>
            edit((g) => {
              g.profile.find((p) => p.id === pointId)!.position[i] = v;
            }),
          ),
        )}
        <label>
          新截面点 ID
          <input
            aria-label="扫掠新截面点 ID"
            value={newPointId}
            disabled={locked}
            onChange={(e) => setNewPointId(e.target.value)}
          />
        </label>
        {newPointId && !newPointValid && (
          <p role="alert">请输入未占用的稳定 ID，例如 point:corner。</p>
        )}
        <button
          type="button"
          aria-label="插入扫掠截面点"
          disabled={
            locked || !point || !newPointValid || draft.profile.length >= 64
          }
          onClick={() => {
            edit((g) => {
              const index = g.profile.findIndex((p) => p.id === pointId),
                a = g.profile[index],
                b = g.profile[(index + 1) % g.profile.length];
              g.profile.splice(index + 1, 0, {
                id: newPointId,
                position: [
                  (a.position[0] + b.position[0]) / 2,
                  (a.position[1] + b.position[1]) / 2,
                ],
              });
            });
            setPoint(newPointId);
          }}
        >
          在截面边上插入中点
        </button>
        <button
          type="button"
          aria-label="删除扫掠截面点"
          disabled={
            locked || !point || draft.profile.length <= 3 || selectedSeam
          }
          onClick={() => {
            edit((g) => {
              g.profile = g.profile.filter((p) => p.id !== pointId);
            });
            setPoint(draft.profile.find((p) => p.id !== pointId)!.id);
          }}
        >
          删除截面点
        </button>
        {selectedSeam && (
          <p>当前点是 UV 接缝；删除前请改选接缝或关闭 UV 映射。</p>
        )}
        <label>
          UV 映射
          <select
            aria-label="扫掠 UV 映射"
            value={String(Boolean(draft.uvMapping))}
            disabled={locked}
            onChange={(e) =>
              edit((g) => {
                if (e.target.value === 'false') delete g.uvMapping;
                else
                  g.uvMapping = {
                    seamPointId: g.profile[0].id,
                    scale: [1, 1],
                    offset: [0, 0],
                  };
              })
            }
          >
            <option value="false">未设置</option>
            <option value="true">参数映射</option>
          </select>
        </label>
        {draft.uvMapping && (
          <>
            <label>
              UV 接缝
              <select
                aria-label="扫掠 UV 接缝"
                value={draft.uvMapping.seamPointId}
                disabled={locked}
                onChange={(e) =>
                  edit((g) => {
                    g.uvMapping!.seamPointId = e.target.value;
                  })
                }
              >
                {draft.profile.map((p) => (
                  <option key={p.id}>{p.id}</option>
                ))}
              </select>
            </label>
            {draft.uvMapping.scale.map((n, i) =>
              numeric(`UV 缩放 ${'UV'[i]}`, n, (v) =>
                edit((g) => {
                  g.uvMapping!.scale[i] = v;
                }),
              ),
            )}
            {draft.uvMapping.offset.map((n, i) =>
              numeric(`UV 偏移 ${'UV'[i]}`, n, (v) =>
                edit((g) => {
                  g.uvMapping!.offset[i] = v;
                }),
              ),
            )}
            <p>
              沿路径与截面生成参数 UV；端盖、内壁可能重叠，不是自动无重叠展开。
            </p>
          </>
        )}
        {draft.up.map((n, i) =>
          numeric(`初始方向 ${'XYZ'[i]}`, n, (v) =>
            edit((g) => {
              g.up[i] = v;
            }),
          ),
        )}
        <label>
          插值
          <select
            aria-label="扫掠插值"
            disabled={locked}
            value={draft.interpolation}
            onChange={(e) =>
              edit((g) => {
                g.interpolation = e.target
                  .value as SweepGeometry['interpolation'];
              })
            }
          >
            <option value="linear">线性</option>
            <option value="catmull-rom">平滑曲线</option>
          </select>
        </label>
        {numeric('每段采样', draft.steps, (v) =>
          edit((g) => {
            g.steps = v;
          }),
        )}
        <label>
          封口
          <select
            aria-label="扫掠封口"
            disabled={locked}
            value={String(draft.caps)}
            onChange={(e) =>
              edit((g) => {
                g.caps = e.target.value === 'true';
              })
            }
          >
            <option value="true">封闭两端</option>
            <option value="false">开放两端</option>
          </select>
        </label>
        <label>
          厚度（留空关闭）
          <input
            aria-label="扫掠厚度"
            disabled={locked}
            type="number"
            step="any"
            value={draft.thickness ?? ''}
            onChange={(e) =>
              edit((g) => {
                if (!e.target.value.trim()) delete g.thickness;
                else g.thickness = Number(e.target.value);
              })
            }
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button
          aria-label="应用扫掠参数"
          disabled={
            locked || JSON.stringify(draft) === JSON.stringify(geometry)
          }
        >
          {busy ? '正在校验扫掠…' : '应用扫掠参数'}
        </button>
      </form>
    </section>
  );
}
