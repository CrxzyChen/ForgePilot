import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Pause, Play, RotateCcw } from 'lucide-react';
import type {
  ChangeSetResourceReview as Review,
  ChangeSetResourceSide,
} from '../../contracts/changeset-resource-review.ts';
import './changeset-resource-review.css';
import type { ChangeSetResourceModelReview } from '../contracts.ts';
import { ChangeSetModelViewport, useChangeSetModelReview } from './ChangeSetModelReview.tsx';

export function ChangeSetResourceReview({ review, preparedModel, onReady }: { review: Review; preparedModel?: ChangeSetResourceModelReview | null; onReady?: (ready: boolean) => void }) {
  const modelReview = useChangeSetModelReview(review, preparedModel);
  const [readiness, setReadiness] = useState({ before: false, after: false });
  const report = useCallback((side: 'before' | 'after', ready: boolean) => setReadiness(previous => previous[side] === ready ? previous : { ...previous, [side]: ready }), []);
  useEffect(() => { onReady?.(readiness.before && readiness.after); }, [onReady, readiness]);
  return (
    <section className="changeset-resource-review" aria-label="资源变更审阅">
      <header>
        <Image aria-hidden="true" />
        <strong title={review.path}>{review.path}</strong>
        <span>提案资源</span>
      </header>
      <div className="changeset-resource-sides">
        {(['before', 'after'] as const).map((side) => (
          <ResourceSide
            key={`${review.id}:${review.proposalHash}:${side}`}
            value={review[side]}
            mime={review.mime}
            modelReview={modelReview}
            onReady={report}
            prepared={Boolean(preparedModel)}
          />
        ))}
      </div>
    </section>
  );
}

function ResourceSide({
  value,
  mime,
  modelReview,
  onReady,
  prepared,
}: {
  value: ChangeSetResourceSide;
  mime: Review['mime'];
  modelReview: ReturnType<typeof useChangeSetModelReview>;
  onReady: (side: 'before' | 'after', ready: boolean) => void;
  prepared: boolean;
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(() =>
      !value.bytes || value.inspection?.kind === 'static-glb'
        ? 'ready'
        : 'loading',
    ),
    [error, setError] = useState('');
  const [playing, setPlaying] = useState(false),
    [position, setPosition] = useState(0),
    [duration, setDuration] = useState(0);
  const audio = useRef<HTMLAudioElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const inspection = value.inspection;
  const [modelReady, setModelReady] = useState(false);
  const [played, setPlayed] = useState(false);
  useEffect(() => {
    onReady(value.side, value.bytes === null || (state === 'ready' && (inspection?.kind === 'static-glb' ? modelReady : inspection?.kind === 'audio' ? played : true)));
  }, [onReady, value.side, value.bytes, state, inspection, modelReady, played]);
  useEffect(() => {
    if (!value.bytes || !inspection || inspection.kind === 'static-glb') return;
    const objectUrl = URL.createObjectURL(
      new Blob([new Uint8Array(value.bytes)], { type: mime }),
    );
    const player = audio.current;
    const picture = image.current;
    if (player) {
      player.src = objectUrl;
      player.load();
    }
    if (picture) picture.src = objectUrl;
    return () => {
      player?.pause();
      player?.removeAttribute('src');
      player?.load();
      picture?.removeAttribute('src');
      URL.revokeObjectURL(objectUrl);
    };
  }, [value, mime, inspection]);
  const fail = (message: string) => {
    audio.current?.pause();
    setPlaying(false);
    setError(message);
    setState('error');
  };
  const toggle = async () => {
    const player = audio.current;
    if (!player) return;
    if (!player.paused) {
      player.pause();
      return;
    }
    try {
      await player.play();
    } catch {
      fail('浏览器无法播放此音频，请重新打开资源审阅。');
    }
  };
  const label = value.side === 'before' ? '变更前' : '变更后';
  return (
    <article
      className="changeset-resource-side"
      data-side={value.side}
      data-state={state}
      data-hash={value.fileHash ?? ''}
      data-inspection={inspection?.kind ?? 'absent'}
    >
      <h3>{label}</h3>
      {value.bytes === null ? (
        <p className="changeset-resource-absent">此版本不存在该资源</p>
      ) : (
        <>
          <dl>
            <div>
              <dt>大小</dt>
              <dd>{value.bytes.byteLength.toLocaleString()} 字节</dd>
            </div>
            <div>
              <dt>SHA-256</dt>
              <dd title={value.fileHash ?? ''}>
                <code>{value.fileHash}</code>
              </dd>
            </div>
          </dl>
          {state === 'error' ? (
            <p role="alert">{error}</p>
          ) : inspection?.kind === 'model-image' ? (
            <>
              <p>
                {inspection.width} × {inspection.height} ·{' '}
                {inspection.hasTransparency ? '含透明通道' : '不透明'} ·{' '}
                {state === 'ready' ? '图片已显示' : '正在解码图片…'}
              </p>
              {/* oxlint-disable-next-line next/no-img-element */}
              <img
                ref={image}
                alt={`${label}图片`}
                onLoad={(event) => {
                  const img = event.currentTarget;
                  if (
                    img.naturalWidth !== inspection.width ||
                    img.naturalHeight !== inspection.height
                  )
                    fail('浏览器与原生图片尺寸不一致。');
                  else setState('ready');
                }}
                onError={() => fail('浏览器无法显示此图片。')}
              />
            </>
          ) : inspection?.kind === 'audio' ? (
            <>
              <p>
                {(inspection.durationMs / 1000).toFixed(2)} 秒 ·{' '}
                {inspection.sampleRateHz} Hz · {inspection.channels} 声道 ·{' '}
                {inspection.codec}
              </p>
              {/* Draft music/SFX may contain no speech. */}
              {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
              <audio
                ref={audio}
                preload="metadata"
                onLoadedMetadata={() => {
                  const seconds = audio.current?.duration ?? 0;
                  if (!Number.isFinite(seconds) || seconds <= 0) {
                    fail('浏览器未能读取音频时长。');
                    return;
                  }
                  setDuration(seconds);
                  setState('ready');
                }}
                onError={() => {
                  if (audio.current?.getAttribute('src'))
                    fail('浏览器无法解码此音频。');
                }}
                onPlay={() => setPlaying(true)}
                onPlaying={() => setPlayed(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
                onTimeUpdate={() =>
                  setPosition(audio.current?.currentTime ?? 0)
                }
              />
              <div className="changeset-resource-audio">
                <button
                  data-action="play"
                  aria-label={playing ? `暂停${label}音频` : `试听${label}音频`}
                  disabled={state !== 'ready'}
                  onClick={() => void toggle()}
                >
                  {playing ? <Pause /> : <Play />}
                  {playing ? '暂停' : '试听'}
                </button>
                <button
                  aria-label={`重播${label}音频`}
                  disabled={state !== 'ready'}
                  onClick={() => {
                    if (audio.current) {
                      audio.current.currentTime = 0;
                      setPosition(0);
                    }
                  }}
                >
                  <RotateCcw />
                </button>
                <input
                  type="range"
                  aria-label={`${label}试听进度`}
                  min="0"
                  max={duration || 1}
                  step="0.01"
                  value={Math.min(position, duration || 1)}
                  disabled={state !== 'ready'}
                  onChange={(event) => {
                    if (audio.current) {
                      audio.current.currentTime = Number(
                        event.currentTarget.value,
                      );
                      setPosition(audio.current.currentTime);
                    }
                  }}
                />
              </div>
              <p aria-live="polite">
                {playing
                  ? '正在试听'
                  : state === 'ready'
                    ? '可试听；尚无人工审阅确认'
                    : '正在读取音频…'}{' '}
                · {position.toFixed(1)} / {duration.toFixed(1)} 秒
              </p>
            </>
          ) : inspection?.kind === 'static-glb' ? (
            <>
              <p>
                {inspection.admission === 'authoring-source' ? '导入源转换与图片校验完成（非运行产物）' : '原生解码完成'} · {inspection.parts} 个部件 ·{' '}
                {inspection.triangles} 个三角形 · {inspection.images} 张图片
              </p>
              <p className="changeset-resource-unavailable">
                {modelReview.model ? '提案模型几何已准备，以下显示独立审阅画面。' : '模型形状尚未加载，内容审阅未完成。'}
              </p>
              {!prepared && <div className="changeset-resource-audio">
                <button data-action="load-model" disabled={modelReview.loading} onClick={() => modelReview.request()}>{modelReview.loading ? '正在准备模型…' : modelReview.model ? '重新载入模型' : '载入模型形状'}</button>
              </div>}
              {modelReview.error && <p role="alert">{modelReview.error}</p>}
              {modelReview.model?.[value.side].model && <ChangeSetModelViewport key={`${modelReview.attempt}:${value.side}`} model={modelReview.model[value.side].model!} animation={modelReview.model[value.side].model!.animation} label={label} onReady={setModelReady} />}
            </>
          ) : null}
        </>
      )}
    </article>
  );
}
