import { useState } from 'react';
import type { AnimationLayerBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationNodeLayerBinding } from '../../contracts/animation-bindings.ts';
export function SceneAnimationLayerParameters({
  binding,
  disabled,
  onPreview,
  onControl,
}: {
  binding: AnimationLayerBinding | AnimationNodeLayerBinding;
  disabled: boolean;
  onPreview: (value: AnimationLayerBinding | AnimationNodeLayerBinding) => void;
  onControl: (control: { kind: 'play' | 'pause' }) => void;
}) {
  const state = binding.layerStack.state;
  const [values, setValues] = useState(
    Object.fromEntries(
      Object.entries(state.parameters).map(([id, value]) => [
        id,
        String(value),
      ]),
    ),
  );
  const valid = Object.values(values).every(
    (value) => value.trim() !== '' && Number.isFinite(Number(value)),
  );
  return (
    <div className="directional-shadow-editor" aria-label="层栈参数">
      <p>
        层栈：{state.stackId}；tick {state.tick}；
        {Object.keys(state.playbacks).length} 个片段实例。
      </p>
      {Object.entries(values).map(([id, value]) => (
        <label className="component-field" key={id}>
          <span>{id}</span>
          <input
            aria-label={`层栈参数 ${id}`}
            type="number"
            step="any"
            disabled={disabled}
            value={value}
            onChange={(e) => setValues({ ...values, [id]: e.target.value })}
          />
        </label>
      ))}
      {!Object.keys(values).length && <p>此层栈没有可调参数。</p>}
      <div className="model-part-actions">
        <button
          disabled={disabled || !valid || !Object.keys(values).length}
          onClick={() =>
            onPreview({
              ...binding,
              layerStack: {
                ...binding.layerStack,
                state: {
                  ...state,
                  parameters: Object.fromEntries(
                    Object.entries(values).map(([id, value]) => [
                      id,
                      Number(value),
                    ]),
                  ),
                },
              },
            })
          }
        >
          预览层栈参数
        </button>
        <button disabled={disabled} onClick={() => onControl({ kind: 'play' })}>
          播放全部片段
        </button>
        <button
          disabled={disabled}
          onClick={() => onControl({ kind: 'pause' })}
        >
          暂停全部片段
        </button>
      </div>
    </div>
  );
}
