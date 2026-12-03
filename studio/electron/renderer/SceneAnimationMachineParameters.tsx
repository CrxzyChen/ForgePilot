import { useState } from 'react';
import type { AnimationSceneBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationNodeMachineBinding } from '../../contracts/animation-bindings.ts';
type MachineBinding = AnimationSceneBinding | AnimationNodeMachineBinding;

export function SceneAnimationMachineParameters({
  binding,
  disabled,
  onPreview,
}: {
  binding: MachineBinding;
  disabled: boolean;
  onPreview: (binding: MachineBinding) => void;
}) {
  const state =
    binding.schemaVersion === '1.7.0'
      ? binding.machine.state
      : binding.machine!.checkpoint.state;
  const [values, setValues] = useState<Record<string, string | boolean>>(
    Object.fromEntries(
      Object.entries(state.parameters).map(([id, value]) => [
        id,
        typeof value === 'boolean' ? value : String(value),
      ]),
    ),
  );
  const valid = Object.values(values).every(
    (value) =>
      typeof value === 'boolean' ||
      (value.trim() !== '' && Number.isFinite(Number(value))),
  );
  return (
    <div className="directional-shadow-editor" aria-label="状态机参数">
      <p>
        状态：{state.stateId}；检查点 tick {state.tick}。参数在运行时驱动过渡。
      </p>
      {Object.entries(values).map(([id, value]) => (
        <label className="component-field" key={id}>
          <span>{id}</span>
          {typeof value === 'boolean' ? (
            <select
              aria-label={`状态机参数 ${id}`}
              disabled={disabled}
              value={String(value)}
              onChange={(e) =>
                setValues({ ...values, [id]: e.target.value === 'true' })
              }
            >
              <option value="false">关闭</option>
              <option value="true">开启</option>
            </select>
          ) : (
            <input
              aria-label={`状态机参数 ${id}`}
              type="number"
              step="any"
              disabled={disabled}
              value={value}
              onChange={(e) => setValues({ ...values, [id]: e.target.value })}
            />
          )}
        </label>
      ))}
      {!Object.keys(values).length && <p>此状态机没有参数。</p>}
      <div className="model-part-actions">
        <button
          disabled={disabled || !valid || !Object.keys(values).length}
          onClick={() => {
            const next = {
              ...state,
              parameters: Object.fromEntries(
                Object.entries(values).map(([id, value]) => [
                  id,
                  typeof value === 'boolean' ? value : Number(value),
                ]),
              ),
            };
            if (binding.schemaVersion === '1.7.0') {
              onPreview({
                ...binding,
                machine: { ...binding.machine, state: next },
              });
              return;
            }
            if (binding.schemaVersion === '1.1.0')
              onPreview({
                ...binding,
                machine: {
                  ...binding.machine!,
                  checkpoint: {
                    ...binding.machine!.checkpoint,
                    state: next,
                  },
                },
              });
          }}
        >
          预览状态机参数
        </button>
      </div>
    </div>
  );
}
