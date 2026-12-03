import { ProjectError } from '../contracts/project.ts';
import type {
  SceneSourceRequest,
  SceneTransformRequest,
  ScenePickRequest,
  SceneRenderPreview,
  SceneRenderViewRequest,
  SceneRenderRetired,
} from '../contracts/scene-render-preview.ts';
import { startSceneRenderSession } from '../workspace/scene-render-session-process.ts';
import type { SceneRenderPreviewInput } from '../workspace/scene-render-source.ts';
import type { ModelImportPreviewRequests } from './model-import-preview-requests.ts';

/** Retained native views consume the same preview lease until process retirement. */
export class SceneRenderSessions {
  // Includes bounded waiting admissions, not just already spawned processes.
  private admissions = new Set<string>();
  private entries = new Map<
    string,
    {
      owner: object;
      sourceHash: string;
      task: ReturnType<typeof startSceneRenderSession>;
    }
  >();
  private leases: ModelImportPreviewRequests;
  private retired: (event: SceneRenderRetired) => void;
  constructor(
    leases: ModelImportPreviewRequests,
    retired: (event: SceneRenderRetired) => void,
  ) {
    this.leases = leases;
    this.retired = retired;
  }
  open(
    owner: object,
    input: Omit<SceneRenderPreviewInput, 'outputDirectory'>,
    current: () => boolean,
  ): Promise<SceneRenderPreview> {
    if (this.admissions.has(input.requestId))
      return Promise.reject(
        new ProjectError(
          'SCENE_RENDER_PREVIEW_STATE',
          'Preview request is already active.',
        ),
      );
    if (this.admissions.size >= 2)
      return Promise.reject(
        new ProjectError(
          'SCENE_RENDER_PREVIEW_STATE',
          'Two preview requests are already active.',
        ),
      );
    this.admissions.add(input.requestId);
    let resolve!: (image: SceneRenderPreview) => void,
      reject!: (e: unknown) => void;
    const ready = new Promise<SceneRenderPreview>((r, j) => {
      resolve = r;
      reject = j;
    });
    void this.leases
      .prepareChange(
        owner,
        input.requestId,
        current,
        async (signal) => {
          const task = startSceneRenderSession(input, signal);
          const entry = { owner, sourceHash: input.expectedSourceHash, task };
          this.entries.set(input.requestId, entry);
          try {
            const first = await task.ready;
            if (!current() || signal.aborted)
              throw new ProjectError(
                'WORKSPACE_CHANGED',
                '场景所属项目已切换。',
              );
            resolve(first.image);
            await task.closed;
            const problem = task.failure();
            if (
              problem &&
              (problem as ProjectError).code !==
                'SCENE_RENDER_PREVIEW_CANCELLED'
            )
              throw problem;
          } finally {
            task.cancel();
            await task.closed;
            if (this.entries.get(input.requestId) === entry)
              this.entries.delete(input.requestId);
            const problem = task.failure();
            this.retired({
              previewId: input.requestId,
              sourceHash: entry.sourceHash,
              ...(problem &&
              (problem as ProjectError).code !==
                'SCENE_RENDER_PREVIEW_CANCELLED'
                ? { error: problem.message }
                : {}),
            });
          }
        },
        45000,
      )
      .catch(reject)
      .finally(() => this.admissions.delete(input.requestId));
    return ready;
  }
  async view(
    owner: object,
    input: SceneRenderViewRequest,
    current: () => boolean,
  ) {
    const entry = this.currentEntry(owner, input, current);
    const result = await entry.task.render({
      requestId: input.requestId,
      sequence: input.sequence,
      worldMatrix: input.worldMatrix,
    });
    if (!current() || this.entries.get(input.previewId) !== entry)
      throw new ProjectError('WORKSPACE_CHANGED', '项目已切换，已丢弃旧画面。');
    return result.image;
  }
  private currentEntry(
    owner: object,
    input: { previewId: string; expectedSourceHash: string },
    current: () => boolean,
  ) {
    const entry = input && this.entries.get(input.previewId);
    if (!entry || entry.owner !== owner || !current())
      throw new ProjectError(
        'SCENE_RENDER_PREVIEW_STATE',
        '场景预览会话已关闭。',
      );
    if (input.expectedSourceHash !== entry.sourceHash) {
      entry.task.cancel();
      throw new ProjectError(
        'SCENE_RENDER_PREVIEW_STALE',
        '场景预览版本已变化。',
      );
    }
    return entry;
  }
  async rebase(owner:object,input:SceneSourceRequest,current:()=>boolean) {
    const entry=this.currentEntry(owner,input,current);
    const result=await entry.task.rebase({requestId:input.requestId,sequence:input.sequence,expectedSourceHash:input.expectedSourceHash,nextSourceHash:input.nextSourceHash});
    if(!current() || this.entries.get(input.previewId)!==entry)throw new ProjectError('WORKSPACE_CHANGED','项目已切换，已丢弃源接续。');
    if(result.kind==='source-adopted')entry.sourceHash=result.image.sourceHash;
    else {entry.task.cancel();await entry.task.closed;if(!current())throw new ProjectError('WORKSPACE_CHANGED','项目已切换。');}
    return result;
  }
  async transform(
    owner: object,
    input: SceneTransformRequest,
    current: () => boolean,
  ) {
    const entry = this.currentEntry(owner, input, current);
    const result = await entry.task.transform({
      requestId: input.requestId,
      sequence: input.sequence,
      edit: input.edit,
    });
    if (!current() || this.entries.get(input.previewId) !== entry)
      throw new ProjectError('WORKSPACE_CHANGED', '项目已切换，已丢弃旧变换。');
    return result.image;
  }
  async pick(owner: object, input: ScenePickRequest, current: () => boolean) {
    const entry = this.currentEntry(owner, input, current);
    const result = await entry.task.pick({
      requestId: input.requestId,
      sequence: input.sequence,
      frameSequence: input.frameSequence,
      point: input.point,
    });
    if (!current() || this.entries.get(input.previewId) !== entry)
      throw new ProjectError('WORKSPACE_CHANGED', '项目已切换，已丢弃旧选择。');
    return result;
  }
}
