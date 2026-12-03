import type { SharedAssetPreview } from '../../../../contracts/library-preview.ts';
import { useEffect, useRef, useState } from 'react';
import { Play, Square, Volume2 } from 'lucide-react';

import {
  SharedAudioPreviewSession,
  type AudioPreviewState,
} from './shared-audio-preview.ts';

export type AudioPreview = Extract<SharedAssetPreview, { kind: 'audio' }>;
export const audioPreviewIdentity = (value: AudioPreview) =>
  JSON.stringify(value.identity);
const time = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;

export function AudioPreviewControls({ source, duration }: { source: string; duration?: number }) {
  const media = useRef<HTMLAudioElement>(null);
  const session = useRef<SharedAudioPreviewSession | null>(null);
  const [mediaDuration, setMediaDuration] = useState<number | undefined>(undefined);
  const [state, setState] = useState<AudioPreviewState>({
    phase: 'ready',
    position: 0,
    error: '',
  });
  useEffect(() => {
    if (!media.current) return;
    const current = new SharedAudioPreviewSession(
      media.current,
      source,
      setState,
    );
    session.current = current;
    return () => {
      current.dispose();
      if (session.current === current) session.current = null;
    };
  }, [source]);
  const length = duration ?? mediaDuration;
  const running = state.phase === 'starting' || state.phase === 'playing';
  return (
    <>
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- Audio asset audition, not speech content. */}
      <audio ref={media} hidden preload="metadata" onDurationChange={event => {
        const seconds = event.currentTarget.duration;
        setMediaDuration(Number.isFinite(seconds) ? seconds : undefined);
      }} />
      <div className="shared-asset-actions">
        <button
          disabled={running || state.phase === 'error'}
          onClick={() => void session.current?.play()}
        >
          <Play />
          {state.phase === 'starting' ? '准备播放…' : '播放试听'}
        </button>
        <button
          disabled={!running && state.position === 0}
          onClick={() => session.current?.stop()}
        >
          <Square />
          停止
        </button>
        <span className="shared-audio-time">
          {time(Math.min(state.position, length ?? state.position))}
          {length !== undefined && ` / ${time(length)}`}
        </span>
      </div>
      <output aria-live="polite">
        {state.phase === 'playing'
          ? '正在试听'
          : state.phase === 'starting'
            ? '正在准备播放'
            : state.phase === 'ended'
              ? '播放完毕'
              : state.phase === 'stopped'
                ? '已停止'
                : state.phase === 'error'
                  ? '试听不可用'
                  : '点击播放试听，不会自动播放。'}
      </output>
      {state.error && (
        <p className="shared-audio-error" role="alert">
          {state.error}
        </p>
      )}
    </>
  );
}

export function SharedAudioPreview({ value }: { value: AudioPreview }) {
  const duration = value.metadata.frames / value.metadata.sampleRate;
  return (
    <section className="shared-audio-preview" aria-label={`音频素材试听：${value.name}`}>
      <div className="shared-audio-heading">
        <Volume2 />
        <strong>{value.name}</strong>
        <span>WAV · 原始音频</span>
      </div>
      <p className="shared-audio-format">
        {(value.metadata.sampleRate / 1000).toLocaleString()} kHz ·{' '}
        {value.metadata.channels === 1 ? '单声道' : '双声道'} · {time(duration)}
      </p>
      <AudioPreviewControls source={value.dataUrl} duration={duration} />
      <small>试听不会修改原文件，也不会将素材加入项目。</small>
    </section>
  );
}
