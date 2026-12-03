type PreviewCandidate = {
  id: string;
  sha256: string;
  mime: string;
  previewImage?: { path: string; sha256: string; mime: string };
};
type PreviewJob = { id: string; candidates: PreviewCandidate[] };
type PreviewRequest = { jobId: string; candidate: PreviewCandidate };
export type AssetCandidatePreviewState = {
  status: 'queued' | 'loading' | 'ready' | 'unavailable' | 'error';
  message?: string;
  retryAfter?: number;
};

const identity = ({ jobId, candidate }: PreviewRequest) =>
  JSON.stringify([
    jobId,
    candidate.id,
    candidate.sha256,
    candidate.mime,
    candidate.previewImage?.path ?? null,
    candidate.previewImage?.sha256 ?? null,
    candidate.previewImage?.mime ?? null,
  ]);
const canLoad = ({ candidate }: PreviewRequest) =>
  /^(image|audio)\//u.test(candidate.mime) ||
  (candidate.mime.startsWith('model/') &&
    Boolean(candidate.previewImage?.mime.startsWith('image/')));

/** One workspace lifetime; no provider calls and no durable review-state writes. */
export class AssetPanelRequests {
  disposed = false;
  #refresh: Promise<void> | null = null;
  #nextRefresh: (() => Promise<void>) | null = null;
  #wanted = new Map<string, PreviewRequest>();
  #cache = new Map<string, string>();
  #retryAfter = new Map<string, number>();
  #failures = new Map<string, string>();
  #loadingKey: string | null = null;
  #stateSignature = '';
  #previewRunning = false;
  #previewActive = false;
  #load: (jobId: string, candidateId: string) => Promise<string>;
  #publish: (previews: Record<string, string>) => void;
  #publishStates: (states: Record<string, AssetCandidatePreviewState>) => void;
  #now: () => number;

  constructor(
    load: (jobId: string, candidateId: string) => Promise<string>,
    publish: (previews: Record<string, string>) => void,
    now = Date.now,
    publishStates: (
      states: Record<string, AssetCandidatePreviewState>,
    ) => void = () => {},
  ) {
    this.#load = load;
    this.#publish = publish;
    this.#now = now;
    this.#publishStates = publishStates;
  }

  /** Coalesce manual refreshes during a poll into one trailing fresh read. */
  refresh(task: () => Promise<void>): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.#nextRefresh = task;
    this.#refresh ??= Promise.resolve().then(async () => {
      try {
        while (this.#nextRefresh && !this.disposed) {
          const next = this.#nextRefresh;
          this.#nextRefresh = null;
          await next();
        }
      } finally {
        this.#refresh = null;
      }
    });
    return this.#refresh;
  }

  setPreviewActive(active: boolean) {
    this.#previewActive = active;
    if (active) void this.#pump();
  }

  updateCandidates(jobs: PreviewJob[]) {
    if (this.disposed) return;
    this.#wanted = new Map(
      jobs.flatMap((job) =>
        job.candidates
          .filter((candidate) => /^(image|audio|model)\//u.test(candidate.mime))
          .map((candidate) => {
            const request = { jobId: job.id, candidate };
            return [identity(request), request] as const;
          }),
      ),
    );
    let removed = false;
    for (const key of this.#cache.keys()) {
      if (!this.#wanted.has(key)) {
        this.#cache.delete(key);
        removed = true;
      }
    }
    for (const key of this.#retryAfter.keys())
      if (!this.#wanted.has(key)) this.#retryAfter.delete(key);
    for (const key of this.#failures.keys())
      if (!this.#wanted.has(key)) this.#failures.delete(key);
    if (removed) this.#emit();
    this.#emitStates();
    void this.#pump();
  }

  #emitStates() {
    if (this.disposed) return;
    const states = Object.fromEntries(
      [...this.#wanted].map(([key, request]) => {
        const state: AssetCandidatePreviewState = !canLoad(request)
          ? {
              status: 'unavailable',
              message: '此模型没有供应商缩略图，可打开三维审阅。',
            }
          : this.#cache.has(key)
            ? { status: 'ready' }
            : this.#loadingKey === key
              ? { status: 'loading' }
              : this.#failures.has(key)
                ? {
                    status: 'error',
                    message: this.#failures.get(key),
                    retryAfter: this.#retryAfter.get(key),
                  }
                : { status: 'queued' };
        return [request.candidate.id, state];
      }),
    );
    const signature = JSON.stringify(states);
    if (signature === this.#stateSignature) return;
    this.#stateSignature = signature;
    this.#publishStates(states);
  }

  #emit() {
    if (this.disposed) return;
    this.#publish(
      Object.fromEntries(
        [...this.#wanted].flatMap(([key, request]) => {
          const url = this.#cache.get(key);
          return url ? [[request.candidate.id, url]] : [];
        }),
      ),
    );
  }

  async #pump() {
    if (this.#previewRunning || !this.#previewActive || this.disposed) return;
    this.#previewRunning = true;
    try {
      while (this.#previewActive && !this.disposed) {
        const next = [...this.#wanted].find(
          ([key, request]) =>
            canLoad(request) &&
            !this.#cache.has(key) &&
            (this.#retryAfter.get(key) ?? 0) <= this.#now(),
        );
        if (!next) break;
        const [key, request] = next;
        this.#loadingKey = key;
        this.#emitStates();
        try {
          // At most one media decode is in flight, including panel re-entry.
          const url = await this.#load(request.jobId, request.candidate.id);
          if (this.disposed) return;
          if (!url) throw new Error('候选缩略图为空，请检查本地预览文件。');
          if (this.#wanted.has(key)) {
            this.#cache.set(key, url);
            this.#retryAfter.delete(key);
            this.#failures.delete(key);
            this.#emit();
          }
        } catch (error) {
          // A bad/missing candidate must not create an IPC storm or block others.
          if (!this.disposed && this.#wanted.has(key)) {
            this.#retryAfter.set(key, this.#now() + 30_000);
            this.#failures.set(
              key,
              (error instanceof Error ? error.message : String(error)).slice(
                0,
                500,
              ),
            );
          }
        } finally {
          this.#loadingKey = null;
          this.#emitStates();
        }
      }
    } finally {
      this.#previewRunning = false;
    }
  }

  dispose() {
    this.disposed = true;
    this.#nextRefresh = null;
    this.#previewActive = false;
    this.#wanted.clear();
    this.#cache.clear();
    this.#retryAfter.clear();
    this.#failures.clear();
    this.#loadingKey = null;
    this.#stateSignature = '';
  }
}

/** Schedule from completion, never from elapsed wall time of an in-flight read. */
export function pollAfterCompletion(
  refresh: () => Promise<void>,
  onError: (error: unknown) => void,
  delay = 1_000,
) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const poll = async () => {
    try {
      await refresh();
    } catch (error) {
      if (!stopped) onError(error);
    } finally {
      if (!stopped) timer = setTimeout(() => void poll(), delay);
    }
  };
  void poll();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
