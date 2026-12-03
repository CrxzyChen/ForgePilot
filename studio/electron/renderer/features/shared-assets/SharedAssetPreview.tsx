import type { SharedAssetPreview as Preview } from '../../../../contracts/library-preview.ts';
/* oxlint-disable next/no-img-element -- Electron displays verified local data URLs, without a Next image server. */

import { ChangeSetModelViewport } from '../../ChangeSetModelReview.tsx';
import {
  SharedAudioPreview,
  audioPreviewIdentity,
} from './SharedAudioPreview.tsx';
import { SharedAnimationPreview } from './SharedAnimationPreview.tsx';

/** Library and ChangeSet previews share decoding, camera, GPU and retirement. */
export function SharedAssetPreview({
  value,
  onClip,
  pendingClip,
  busy,
}: {
  value: Preview;
  onClip?: (clipId: string) => void;
  pendingClip?: string;
  busy?: boolean;
}) {
  if (value.kind === 'effect')
    return (
      <section className="shared-animation-preview">
        <strong>{value.name}</strong>
        <p>
          单次触发后的真实时序采样 · 总时长{' '}
          {(value.durationTicks / value.ticksPerSecond).toFixed(2)} 秒
        </p>
        <div className="shared-animation-samples">
          {value.samples.map((sample) => (
            <figure key={sample.index}>
              <img
                src={sample.dataUrl}
                alt={`${value.name} · ${(sample.tick / value.ticksPerSecond).toFixed(2)} 秒`}
              />
              <figcaption>
                {(sample.tick / value.ticksPerSecond).toFixed(2)} 秒 · Tick{' '}
                {sample.tick}
              </figcaption>
            </figure>
          ))}
        </div>
        <small>
          由原生运行时推进 Tick
          后渲染，保留独立粒子历史。这是选定时刻的画面，声音未播放；
          {value.audio.cueCount} 段音频须在游戏中试听。
        </small>
      </section>
    );
  if (value.kind === 'animation')
    return (
      <SharedAnimationPreview
        value={value}
        onClip={onClip}
        pendingClip={pendingClip}
        busy={busy}
      />
    );
  if (value.kind === 'audio')
    return (
      <SharedAudioPreview key={audioPreviewIdentity(value)} value={value} />
    );
  if (value.kind === 'environment')
    return (
      <div className="shared-environment-preview">
        <strong>{value.preset.name}</strong>
        <p>一个昼夜周期的四个时刻 · 原生 GPU 实渲染</p>
        <div className="environment-samples">
          {value.samples.map((sample) => (
            <figure key={sample.tick}>
              <img
                src={sample.dataUrl}
                alt={`环境预览 ${sample.hour.toFixed(1)} 时`}
              />
              <figcaption>
                {sample.hour.toFixed(1)} 时 · Tick {sample.tick}
              </figcaption>
            </figure>
          ))}
        </div>
        <small>
          使用统一测试地面、粗糙材质、金属与夜灯；实际场景的遮挡和材质会影响效果。
        </small>
      </div>
    );
  if (value.kind === 'model')
    return (
      <div className="shared-asset-model">
        <ChangeSetModelViewport
          model={value}
          label="共享素材"
          readyText="拖动旋转，滚轮缩放 · 项目内使用原始材质与尺度"
        />
      </div>
    );
  if (value.kind === 'native-water-model')
    return (
      <figure>
        <img className="shared-asset-image" src={value.dataUrl} alt={value.name + '原生水面预览'} />
        <figcaption>原生 Player 水面材质预览。将礁石放入场景水线可观察飞沫。</figcaption>
      </figure>
    );
  if (value.kind === 'texture')
    return (
      <img
        className="shared-asset-image"
        src={value.dataUrl}
        alt="素材贴图预览"
      />
    );
  if (value.kind !== 'material')
    return <p role="alert">此素材暂不支持预览。</p>;
  return (
    <div className="shared-material-preview">
      <span
        className="shared-material-swatch"
        style={{
          backgroundColor:
            'rgba(' +
            value.material.baseColor
              .map((v, i) => (i < 3 ? Math.round(v * 255) : v))
              .join(',') +
            ')',
        }}
      />
      <strong>{value.material.name}</strong>
      <small>基础色预览；完整材质效果以模型发布视口为准。</small>
      <pre>{JSON.stringify(value.material, null, 2)}</pre>
    </div>
  );
}
