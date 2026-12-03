/** Browser audition only; native game admission and playback have other owners. */
export type PreviewMedia = {
  src: string;
  currentTime: number;
  preload: string;
  autoplay: boolean;
  readonly error: { code: number } | null;
  play(): Promise<void>;
  pause(): void;
  load(): void;
  removeAttribute(name: string): void;
  addEventListener(name: string, listener: () => void): void;
  removeEventListener(name: string, listener: () => void): void;
};
export type AudioPreviewState = {
  phase: 'ready' | 'starting' | 'playing' | 'stopped' | 'ended' | 'error';
  position: number;
  error: string;
};

export class SharedAudioPreviewSession {
  #closed = false;
  #revision = 0;
  #state: AudioPreviewState = { phase: 'ready', position: 0, error: '' };
  readonly #media: PreviewMedia;
  readonly #format: string;
  readonly #changed: (state: AudioPreviewState) => void;
  readonly #listeners: Array<[string, () => void]>;

  constructor(
    media: PreviewMedia,
    source: string,
    changed: (state: AudioPreviewState) => void,
  ) {
    this.#media = media;
    this.#format = source.startsWith('data:audio/ogg;') ? 'OGG' : 'WAV';
    this.#changed = changed;
    this.#listeners = [
      [
        'playing',
        () => {
          if (this.#closed) return;
          if (!['starting', 'playing'].includes(this.#state.phase)) {
            media.pause();
            return;
          }
          this.#set({ phase: 'playing' });
        },
      ],
      [
        'timeupdate',
        () => {
          if (!this.#closed)
            this.#set({
              position: Number.isFinite(media.currentTime)
                ? media.currentTime
                : 0,
            });
        },
      ],
      [
        'ended',
        () => {
          if (!this.#closed) this.#set({ phase: 'ended' });
        },
      ],
      [
        'error',
        () =>
          this.#fail(
            media.error?.code === 4
              ? `浏览器不支持此原始 ${this.#format} 的试听解码；素材未转换。`
              : '音频试听失败，可能是媒体解码或输出设备不可用。请重新选择后重试。',
          ),
      ],
    ];
    for (const [name, listener] of this.#listeners)
      media.addEventListener(name, listener);
    media.autoplay = false;
    media.preload = 'metadata';
    media.src = source;
    media.load();
    this.#changed({ ...this.#state });
  }
  #set(update: Partial<AudioPreviewState>) {
    this.#state = { ...this.#state, ...update };
    this.#changed({ ...this.#state });
  }
  #fail(message: string) {
    if (this.#closed) return;
    this.dispose();
    this.#set({ phase: 'error', error: message });
  }
  async play() {
    if (this.#closed || ['starting', 'playing'].includes(this.#state.phase))
      return;
    const revision = ++this.#revision;
    this.#set({ phase: 'starting', error: '' });
    try {
      await this.#media.play();
      if (this.#closed) return;
      if (revision !== this.#revision) {
        if (this.#state.phase === 'stopped') this.#media.pause();
        return;
      }
      this.#set({ phase: 'playing' });
    } catch (error) {
      if (!this.#closed && revision === this.#revision)
        this.#fail(
          error instanceof Error && error.name === 'NotAllowedError'
            ? '浏览器未允许播放，请重新选择素材并点击试听。'
            : `无法播放此原始 ${this.#format}；浏览器解码或输出设备失败，素材未转换。`,
        );
    }
  }
  stop() {
    if (this.#closed) return;
    this.#revision++;
    this.#media.pause();
    this.#media.currentTime = 0;
    this.#set({ phase: 'stopped', position: 0 });
  }
  dispose() {
    if (this.#closed) return;
    this.#closed = true;
    this.#revision++;
    for (const [name, listener] of this.#listeners)
      this.#media.removeEventListener(name, listener);
    this.#media.pause();
    this.#media.removeAttribute('src');
    this.#media.preload = 'none';
    this.#media.load();
  }
}
