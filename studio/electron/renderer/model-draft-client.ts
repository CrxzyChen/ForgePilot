import type { ModelDraftRequest } from '../../model/model-draft-session.ts';
import { ModelDocumentError } from '../../contracts/model-error.ts';
import type { ModelHistoryCheckpoint } from '../../model/model-draft.ts';
type Result = {
  source: string;
  canUndo: boolean;
  canRedo: boolean;
  checkpoint: ModelHistoryCheckpoint;
};

/** Single-flight model editing; expensive validation stays off the renderer input thread. */
export class ModelDraftClient {
  #worker: Worker | null = null;
  #next = 0;
  #checkpoints = new Map<string, ModelHistoryCheckpoint>();
  #workerPaths = new Set<string>();
  private readonly createWorker: () => Worker;
  private readonly loadMaterials?: (
    sources: string[],
    request: ModelDraftRequest,
    signal: AbortSignal,
  ) => Promise<ReadonlyMap<string, string>>;
  constructor(
    createWorker: () => Worker = () =>
      new Worker(new URL('./model-draft.worker.ts', import.meta.url), {
        type: 'module',
      }),
    loadMaterials?: (
      sources: string[],
      request: ModelDraftRequest,
      signal: AbortSignal,
    ) => Promise<ReadonlyMap<string, string>>,
  ) {
    this.createWorker = createWorker;
    this.loadMaterials = loadMaterials;
  }
  #pending: {
    id: number;
    path: string;
    resolve: (result: Result) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
    controller: AbortController;
  } | null = null;
  run(request: ModelDraftRequest): Promise<Result> {
    if (this.#pending)
      return Promise.reject(new Error('已有模型修改正在处理。'));
    if (!this.#checkpoints.has(request.path) && this.#checkpoints.size >= 16)
      return Promise.reject(
        new ModelDocumentError(
          'MODEL_DRAFT_SESSION_LIMIT',
          '',
          '同时编辑的模型文档已达到 16 个，请先关闭一些模型文档。',
        ),
      );
    if (!this.#worker) {
      const worker = this.createWorker();
      this.#worker = worker;
      this.#worker.onmessage = (event) => {
        const pending = this.#pending;
        if (!pending || pending.id !== event.data.id) return;
        clearTimeout(pending.timer);
        this.#pending = null;
        if (event.data.error) {
          const e = event.data.error;
          pending.reject(new ModelDocumentError(e.code, e.path, e.message));
        } else {
          const retained = [...this.#checkpoints.entries()]
            .filter(([path]) => path !== pending.path)
            .map(([, checkpoint]) => checkpoint);
          retained.push(event.data.result.checkpoint);
          const bytes = retained.reduce(
            (total, checkpoint) =>
              total +
              [
                checkpoint.source,
                ...checkpoint.past,
                ...checkpoint.future,
              ].reduce((size, source) => size + source.length * 2, 0),
            0,
          );
          if (bytes > 128 * 1024 * 1024) {
            this.dispose();
            pending.reject(
              new ModelDocumentError(
                'MODEL_DRAFT_HISTORY_BUDGET',
                '',
                '模型历史超过内存预算，请先关闭不再编辑的模型。当前修改未应用。',
              ),
            );
            return;
          }
          this.#checkpoints.set(pending.path, event.data.result.checkpoint);
          this.#workerPaths.add(pending.path);
          pending.resolve(event.data.result);
        }
      };
      this.#worker.onerror = () => {
        if (this.#worker === worker)
          this.dispose('模型编辑进程失败，请重试；源文件未修改。');
      };
    }
    const id = ++this.#next;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => this.dispose('模型修改超时，已取消；源文件未修改。'),
        15_000,
      );
      const controller = new AbortController();
      this.#pending = {
        id,
        path: request.path,
        resolve,
        reject,
        timer,
        controller,
      };
      const checkpoint = this.#checkpoints.get(request.path);
      if (checkpoint && checkpoint.source !== request.source)
        this.#checkpoints.delete(request.path);
      const sources =
        checkpoint?.source === request.source
          ? [request.source, ...checkpoint.past, ...checkpoint.future]
          : [request.source];
      void (
        this.loadMaterials
          ? this.loadMaterials(
              [...new Set(sources)],
              request,
              controller.signal,
            )
          : Promise.resolve(request.materialSources)
      )
        .then((materialSources) => {
          if (this.#pending?.id !== id || controller.signal.aborted) return;
          this.#worker!.postMessage({
            id,
            request: {
              ...request,
              materialSources,
              checkpoint:
                !this.#workerPaths.has(request.path) &&
                checkpoint?.source === request.source
                  ? checkpoint
                  : undefined,
            },
          });
        })
        .catch((error) => {
          if (this.#pending?.id !== id) return;
          clearTimeout(timer);
          this.#pending = null;
          controller.abort();
          reject(error);
        });
    });
  }
  close(path: string) {
    this.#checkpoints.delete(path);
    this.#workerPaths.delete(path);
    if (this.#pending?.path === path) {
      this.dispose('模型文档已关闭，未完成的修改已取消。');
      return;
    }
    this.#worker?.postMessage({ id: ++this.#next, close: path });
  }
  dispose(message = '模型编辑已取消。') {
    this.#worker?.terminate();
    this.#worker = null;
    this.#workerPaths.clear();
    const pending = this.#pending;
    this.#pending = null;
    if (pending) {
      pending.controller.abort();
      clearTimeout(pending.timer);
      pending.reject(new Error(message));
    }
  }
}
