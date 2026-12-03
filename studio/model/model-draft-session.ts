import { ModelDraft, type ModelHistoryCheckpoint } from './model-draft.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

export interface ModelDraftRequest {
  path: string;
  source: string;
  sourceHash: string;
  command: 'edit' | 'undo' | 'redo';
  operations?: unknown;
  checkpoint?: ModelHistoryCheckpoint;
  materialSources?: ReadonlyMap<string, string>;
}

/** Worker-owned unsaved history, addressed by document path, never a filesystem writer. */
export class ModelDraftSession {
  #drafts = new Map<string, ModelDraft>();
  close(path: string) {
    this.#drafts.delete(path);
  }
  transition(request: ModelDraftRequest) {
    if (!['edit', 'undo', 'redo'].includes(request.command))
      throw new ModelDocumentError(
        'MODEL_COMMAND_UNKNOWN',
        '/command',
        '未知模型草稿命令。',
      );
    let draft = this.#drafts.get(request.path);
    if (!draft && request.checkpoint) {
      if (request.checkpoint.source !== request.source)
        throw new ModelDocumentError(
          'MODEL_DRAFT_HISTORY_CHANGED',
          '',
          '恢复历史与当前源码不一致。',
        );
      if (this.#drafts.size >= 16)
        throw new ModelDocumentError(
          'MODEL_DRAFT_SESSION_LIMIT',
          '',
          '请先关闭一些模型文档。',
        );
      draft = ModelDraft.recover(
        request.checkpoint,
        request.sourceHash,
        request.materialSources,
      );
      this.#drafts.set(request.path, draft);
    }
    if (!draft || draft.source !== request.source) {
      if (request.command !== 'edit')
        throw new ModelDocumentError(
          'MODEL_DRAFT_HISTORY_CHANGED',
          '',
          '源码已改变，旧的模型草稿历史不能覆盖当前版本。',
        );
      if (!draft && this.#drafts.size >= 16)
        throw new ModelDocumentError(
          'MODEL_DRAFT_SESSION_LIMIT',
          '',
          '同时编辑的模型文档已达到 16 个，请先关闭一些模型文档。',
        );
      draft = new ModelDraft(
        request.source,
        request.sourceHash,
        request.materialSources,
      );
      this.#drafts.set(request.path, draft);
    }
    draft.setMaterialSources(request.materialSources ?? new Map());
    if (request.command === 'edit') draft.apply(request.operations);
    else if (request.command === 'undo') draft.undo();
    else draft.redo();
    return {
      source: draft.source,
      canUndo: draft.canUndo,
      canRedo: draft.canRedo,
      checkpoint: draft.checkpoint(),
    };
  }
}
