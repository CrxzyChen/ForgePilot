import { useState } from 'react';
import type { AnimationSceneBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationInstanceControl } from '../../animation/animation-instance.ts';
export function SceneAnimationPlayback({
  binding,
  disabled,
  onControl,
  onLoop,
}: {
  binding:
    | AnimationSceneBinding
    | import('../../contracts/animation-bindings.ts').AnimationNodeBinding;
  disabled: boolean;
  onControl: (control: AnimationInstanceControl) => void;
  onLoop: () => void;
}) {
  const [position, setPosition] = useState(String(binding.state.positionTick));
  const [numerator, setNumerator] = useState(
    String(binding.state.speed.numerator),
  );
  const [denominator, setDenominator] = useState(
    String(binding.state.speed.denominator),
  );
  const validPosition =
    position.trim() !== '' &&
    Number.isFinite(Number(position)) &&
    Number(position) >= 0 &&
    Number(position) <= Number.MAX_SAFE_INTEGER;
  const n = Number(numerator),
    d = Number(denominator),
    validSpeed =
      numerator.trim() !== '' &&
      denominator.trim() !== '' &&
      Number.isInteger(n) &&
      Number.isInteger(d) &&
      n >= 0 &&
      d >= 1 &&
      d <= 1000 &&
      n <= 16000 &&
      n <= 16 * d;
  return (
    <div className="directional-shadow-editor" aria-label="实例播放设置">
      <p>
        保存的播放状态：{binding.state.playing ? '播放' : '暂停'}，
        {binding.state.loop ? '循环' : '单次'}。基准 tick{' '}
        {binding.state.anchorTick}；确认后保存到场景。
      </p>
      <div className="model-part-actions">
        <button
          disabled={disabled}
          onClick={() =>
            onControl({ kind: binding.state.playing ? 'pause' : 'play' })
          }
        >
          {binding.state.playing ? '暂停动画' : '播放动画'}
        </button>
        <button disabled={disabled} onClick={onLoop}>
          {binding.state.loop ? '关闭循环' : '开启循环'}
        </button>
      </div>
      <label className="component-field">
        <span>位置（动画 tick）</span>
        <input
          aria-label="动画播放位置"
          type="number"
          min={0}
          step="any"
          value={position}
          disabled={disabled}
          onChange={(e) => setPosition(e.target.value)}
        />
      </label>
      <div className="model-part-actions">
        <button
          disabled={disabled || !validPosition}
          onClick={() =>
            onControl({ kind: 'seek', positionTick: Number(position) })
          }
        >
          预览动画定位
        </button>
      </div>
      <label className="component-field">
        <span>速度分子</span>
        <input
          aria-label="动画速度分子"
          type="number"
          min={0}
          max={16000}
          step={1}
          value={numerator}
          disabled={disabled}
          onChange={(e) => setNumerator(e.target.value)}
        />
      </label>
      <label className="component-field">
        <span>速度分母</span>
        <input
          aria-label="动画速度分母"
          type="number"
          min={1}
          max={1000}
          step={1}
          value={denominator}
          disabled={disabled}
          onChange={(e) => setDenominator(e.target.value)}
        />
      </label>
      <div className="model-part-actions">
        <button
          disabled={disabled || !validSpeed}
          onClick={() =>
            onControl({ kind: 'speed', numerator: n, denominator: d })
          }
        >
          预览动画速度
        </button>
      </div>
    </div>
  );
}
