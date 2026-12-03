import type { StudioWorkspaceState } from '../../../../workspace/workspace-types.ts';
import { acknowledgeEditorSave, reconcileEditorExternalRead, type EditorBuffer } from './editor-save-state.ts';

export type DocumentTab = Readonly<
  StudioWorkspaceState['openDocuments'][number]
>;
type Update<T> = T | ((current: T) => T);
type DiskText = { source: string; hash: string };
type ValidatedEdit = {
  path: string;
  baseHash: string;
  generation: number;
  resultSource: string | null;
  settled: boolean;
  saveRequested: boolean;
};
type Buffers = Readonly<Record<string, Readonly<EditorBuffer>>>;
type InspectorDraft = { path: string; revision: object; save: () => Promise<boolean> };
export type DocumentSnapshot = Readonly<{
  documents: readonly DocumentTab[];
  activeDocument: string | null;
  buffers: Buffers;
  inspectorDraftPaths: readonly string[];
}>;

/** Owns one Workbench's documents. Domain editors supply edits; I/O stays in ports. */
export class DocumentSession {
  #snapshot: DocumentSnapshot;
  #listeners = new Set<() => void>();
  #generations = new Map<string, number>();
  #opening = new Set<{ path: string }>();
  #saves = new Map<string, symbol>();
  #fileOperation: { destination?: string } | null = null;
  #epoch = 0;
  #active = true;
  #closing = false;
  #validation: ValidatedEdit | null = null;
  #activityListeners = new Set<() => void>();
  #inspectorDrafts = new Map<object, InspectorDraft>();
  #inspectorWrites = new Map<Promise<boolean>, string>();

  get inspectorDrafts(): readonly InspectorDraft[] {
    return [...this.#inspectorDrafts.values()];
  }

  setInspectorDraft(owner: object, draft: InspectorDraft | null): void {
    const previous = this.#inspectorDrafts.get(owner);
    if (draft && this.#active && !this.#closing) this.#inspectorDrafts.set(owner, draft);
    else this.#inspectorDrafts.delete(owner);
    // Typing within an existing draft only changes the field, not the tab strip.
    if (Boolean(previous) !== this.#inspectorDrafts.has(owner))
      this.#commit({...this.#snapshot, inspectorDraftPaths: [...new Set(this.inspectorDrafts.map(d => d.path))]});
  }

  trackInspectorWrite(path: string, result: Promise<boolean>): void {
    this.#inspectorWrites.set(result, path);
    const finish = () => { this.#inspectorWrites.delete(result); this.#activityChanged(); };
    void result.then(finish, finish);
  }

  pendingInspectorWrites(paths?: readonly string[]): Promise<boolean>[] {
    return [...this.#inspectorWrites].filter(([, path]) => !paths || paths.includes(path)).map(([write]) => write);
  }

  async saveInspectorDrafts(path?: string): Promise<boolean> {
    const requested = new Map(this.#inspectorDrafts);
    const pending = this.pendingInspectorWrites(path === undefined ? undefined : [path]);
    if (pending.length && !(await Promise.all(pending)).every(Boolean)) return false;
    for (const [owner, draft] of requested) {
      if (path !== undefined && draft.path !== path) continue;
      const current = this.#inspectorDrafts.get(owner);
      if (current && (current.revision !== draft.revision || !await current.save())) return false;
    }
    return !this.inspectorDrafts.some(draft => path === undefined || draft.path === path);
  }

  dirtyPaths(): string[] {
    return [...new Set([
      ...Object.entries(this.#snapshot.buffers).filter(([, b]) => b.source !== b.savedSource).map(([path]) => path),
      ...this.#snapshot.inspectorDraftPaths,
    ])];
  }

  /** A bounded barrier over existing work, never a save acknowledgement by itself. */
  waitForIdle(signal: AbortSignal, timeoutMs = 60000): Promise<void> {
    return new Promise((resolve, reject) => {
      const finish = (error?: Error) => {
        clearTimeout(timer);
        this.#activityListeners.delete(check);
        signal.removeEventListener('abort', check);
        if (error) reject(error); else resolve();
      };
      const check = () => {
        if (signal.aborted || !this.#active) finish(new Error('SOURCE_HANDOFF_CANCELLED'));
        else if (!this.saving && (!this.#validation || this.#validation.settled)) finish();
      };
      const timer = setTimeout(() => finish(new Error('SOURCE_HANDOFF_TIMEOUT')), timeoutMs);
      this.#activityListeners.add(check);
      signal.addEventListener('abort', check, { once: true });
      check();
    });
  }
  #activityChanged(): void { for (const listener of this.#activityListeners) listener(); }

  get pendingValidation(): Readonly<ValidatedEdit> | null {
    return this.#validation;
  }
  beginValidation(path: string, baseHash: string): Readonly<ValidatedEdit> {
    if (!this.#active || this.#closing)
      throw Error('DOCUMENT_SESSION_CLOSING: 项目正在关闭，未开始新的文档校验。');
    if (this.#fileOperation)
      throw Error('DOCUMENT_WRITE_PENDING: 项目文件正在更改，请稍后再校验。');
    return (this.#validation = {
      path,
      baseHash,
      generation: this.generation(path),
      resultSource: null,
      settled: false,
      saveRequested: false,
    });
  }
  finishValidation(
    operation: Readonly<ValidatedEdit>,
    resultSource: string | null,
  ): void {
    if (this.#validation !== operation) return;
    this.#validation.resultSource = resultSource;
    this.#validation.settled = true;
    this.#activityChanged();
  }
  requestValidatedSave(path?: string): 'new' | 'existing' | false {
    const operation = this.#validation;
    if (
      !operation ||
      operation.settled ||
      (path !== undefined && operation.path !== path)
    )
      return false;
    const result = operation.saveRequested ? 'existing' : 'new';
    operation.saveRequested = true;
    return result;
  }
  consumeValidatedSave(): Readonly<ValidatedEdit> | null {
    const operation = this.#validation;
    if (!operation?.settled || !operation.saveRequested) return null;
    operation.saveRequested = false;
    return operation;
  }

  constructor(documents: DocumentTab[]) {
    this.#snapshot = {
      documents,
      activeDocument: documents[0]?.path ?? null,
      buffers: {},
      inspectorDraftPaths: [],
    };
  }

  getSnapshot = (): DocumentSnapshot => this.#snapshot;
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
  activate(): void {
    this.#active = true;
  }
  connect(): () => void {
    this.dispose();
    this.activate();
    const epoch = this.#epoch;
    return () => {
      if (this.#epoch === epoch) this.dispose();
    };
  }
  dispose(): void {
    this.#active = false;
    this.#closing = false;
    this.#epoch++;
    this.#saves.clear();
    this.#inspectorDrafts.clear();
    if (this.#snapshot.inspectorDraftPaths.length)
      this.#snapshot = {...this.#snapshot, inspectorDraftPaths: []};
    this.#inspectorWrites.clear();
    this.#opening.clear();
    this.#fileOperation = null;
    this.#validation = null;
    this.#activityChanged();
  }
  generation(path: string): number {
    return this.#epoch + (this.#generations.get(path) ?? 0);
  }
  async openFile(path: string, open: (generation: number) => Promise<void>): Promise<void> {
    const pending = { path };
    this.#opening.add(pending);
    try {
      await open(this.generation(path));
    } finally {
      this.#opening.delete(pending);
    }
  }
  isCurrent(path: string, generation: number): boolean {
    return this.#active && !this.#closing && this.#fileOperation?.destination !== path && this.generation(path) === generation;
  }
  get saving(): boolean {
    return this.#saves.size > 0 || this.#inspectorWrites.size > 0 || this.#fileOperation !== null;
  }

  /** Admit closure before retiring the host; an unsuccessful close can resume
   * this exact session without discarding documents or changing generations. */
  prepareClose(confirmDiscard: (paths: readonly string[]) => boolean): boolean {
    if (!this.#active || this.#closing) return false;
    if (this.saving || (this.#validation && (!this.#validation.settled || this.#validation.saveRequested)))
      throw Error('DOCUMENT_CLOSE_PENDING: 文档正在保存或校验，请等待完成后再关闭项目。');
    const dirty = this.dirtyPaths();
    if (dirty.length && !confirmDiscard(dirty)) return false;
    this.#closing = true;
    return true;
  }
  cancelClose(): void {
    if (!this.#closing) return;
    this.#closing = false;
    // A document load may have completed while close admission rejected its
    // result. Republish the buffer dependency so the mounted editor retries it.
    this.#commit({ ...this.#snapshot, buffers: { ...this.#snapshot.buffers } });
  }

  #commit(next: DocumentSnapshot): void {
    if (!this.#active || this.#closing || next === this.#snapshot) return;
    this.#snapshot = next;
    for (const listener of this.#listeners) listener();
  }
  updateDocuments = (update: Update<readonly DocumentTab[]>): void => {
    const documents =
      typeof update === 'function' ? update(this.#snapshot.documents) : update;
    if (documents !== this.#snapshot.documents)
      this.#commit({ ...this.#snapshot, documents });
  };
  activateDocument = (activeDocument: string | null): void => {
    if (activeDocument !== this.#snapshot.activeDocument)
      this.#commit({ ...this.#snapshot, activeDocument });
  };
  updateBuffers = (update: Update<Buffers>): void => {
    const buffers =
      typeof update === 'function' ? update(this.#snapshot.buffers) : update;
    if (buffers !== this.#snapshot.buffers)
      this.#commit({ ...this.#snapshot, buffers });
  };

  installRead(path: string, generation: number, disk: DiskText): boolean {
    if (
      !this.isCurrent(path, generation) ||
      !this.#snapshot.documents.some((tab) => tab.path === path)
    )
      return false;
    this.updateBuffers((current) =>
      current[path]
        ? current
        : {
            ...current,
            [path]: {
              source: disk.source,
              savedSource: disk.source,
              baseHash: disk.hash,
            },
          },
    );
    return true;
  }

  async save(
    path: string,
    buffer: EditorBuffer,
    persist: () => Promise<DiskText & { normalizedSource?: string }>,
  ): Promise<boolean> {
    const latest = this.#snapshot.buffers[path];
    if (
      !this.#active ||
      this.#closing ||
      this.#fileOperation ||
      this.#saves.has(path) ||
      !latest ||
      latest.source !== buffer.source ||
      latest.baseHash !== buffer.baseHash
    )
      return false;
    const generation = this.generation(path);
    const token = Symbol(path);
    this.#saves.set(path, token);
    try {
      const saved = await persist();
      if (!this.isCurrent(path, generation)) return false;
      this.updateBuffers((current) => {
        const normalized = saved.normalizedSource === saved.source;
        const acknowledged = acknowledgeEditorSave(
          normalized && current[path]?.source === buffer.source
            ? { ...current[path], source: saved.source }
            : current[path],
          normalized ? { ...buffer, source: saved.source } : buffer,
          saved,
        );
        return acknowledged && acknowledged !== current[path]
          ? { ...current, [path]: acknowledged }
          : current;
      });
      return true;
    } finally {
      if (this.#saves.get(path) === token) this.#saves.delete(path);
      this.#activityChanged();
    }
  }

  reconcileRead(
    path: string,
    generation: number,
    observed: EditorBuffer,
    disk: DiskText,
  ): void {
    if (!this.isCurrent(path, generation)) return;
    this.updateBuffers((current) => {
      const next = reconcileEditorExternalRead(current[path], observed, disk);
      return next && next !== current[path]
        ? { ...current, [path]: next }
        : current;
    });
  }

  async #changeFiles(
    destination: string | undefined,
    change: (current: () => boolean) => Promise<void>,
  ): Promise<void> {
    if (!this.#active || this.#closing)
      throw Error('DOCUMENT_SESSION_CLOSING: 项目正在关闭。');
    if (this.saving || (this.#validation && (!this.#validation.settled || this.#validation.saveRequested)))
      throw Error('DOCUMENT_WRITE_PENDING: 请等待当前文档操作完成后重试。');
    const operation = { destination };
    this.#fileOperation = operation;
    try {
      await change(() => this.#fileOperation === operation);
    } finally {
      if (this.#fileOperation === operation) this.#fileOperation = null;
      this.#activityChanged();
    }
  }

  /** The workspace transaction moves the saved bytes; this owner moves the live draft. */
  async moveFile(from: string, to: string, persist: () => Promise<DocumentTab['kind'] | void>): Promise<void> {
    await this.#changeFiles(to, async (current) => {
      if (this.inspectorDrafts.some(draft => draft.path === from))
        throw Error('请先保存或取消属性草稿，再移动场景。');
      if (this.#snapshot.documents.some(tab => tab.path === to))
        throw Error('DOCUMENT_DESTINATION_OPEN: 请先关闭目标路径的文档再移动。');
      const destinationKind = await persist();
      if (!current()) return;
      const { documents, activeDocument, buffers } = this.#snapshot;
      this.#invalidate(to);
      const moved = buffers[from];
      if (!moved || moved.source === moved.savedSource) {
        this.close([from], () => true);
        return;
      }
      this.#invalidate(from);
      const remaining = { ...buffers };
      delete remaining[from];
      this.#commit({
        ...this.#snapshot,
        documents: documents.map(tab => tab.path === from
          ? { ...tab, path: to, title: to.split('/').at(-1)!,
              // A draft changing document type remains editable as source until reopened.
              kind: destinationKind && tab.kind === destinationKind ? tab.kind : 'code' }
          : tab),
        activeDocument: activeDocument === from ? to : activeDocument,
        buffers: { ...remaining, [to]: moved },
      });
    });
  }

  async replaceText(
    query: string,
    replacement: string,
    persist: () => Promise<readonly string[]>,
    read: (path: string) => Promise<DiskText>,
  ): Promise<void> {
    await this.#changeFiles(undefined, async (current) => {
      const changed = await persist();
      if (!current()) return;
      const open = new Set(this.#snapshot.documents
        .filter(tab => this.#snapshot.buffers[tab.path] ||
          ['code', 'model', 'material', 'animation', 'prefab'].includes(tab.kind))
        .map(tab => tab.path));
      const tracked = new Set([...open, ...Array.from(this.#opening, pending => pending.path)]);
      const results = await Promise.allSettled(changed.filter(path => tracked.has(path)).map(async path => {
        const generation = this.#invalidate(path);
        if (!open.has(path)) return;
        const observed = this.#snapshot.buffers[path];
        const disk = await read(path);
        if (!current() || !this.isCurrent(path, generation)) return;
        if (!observed) {
          this.installRead(path, generation, disk);
          return;
        }
        const latest = this.#snapshot.buffers[path];
        if (!latest || latest.baseHash !== observed.baseHash || latest.baseHash === disk.hash) return;
        if (latest.source === latest.savedSource ||
            !observed.savedSource.includes(query) ||
            observed.savedSource.replaceAll(query, replacement) !== disk.source ||
            (latest.externalConflict && latest.externalHash !== disk.hash)) {
          this.reconcileRead(path, generation, observed, disk);
          return;
        }
        // Rebase only the edit the user approved onto the latest unsaved text.
        this.updateBuffers(buffers => ({ ...buffers, [path]: {
          source: latest.source.replaceAll(query, replacement),
          savedSource: disk.source,
          baseHash: disk.hash,
        } }));
      }));
      for (const result of results) if (result.status === 'rejected') throw result.reason;
    });
  }

  #invalidate(path: string): number {
    this.#generations.set(path, (this.#generations.get(path) ?? 0) + 1);
    return this.generation(path);
  }

  close(
    paths: string[],
    confirmDiscard: (dirty: DocumentTab[]) => boolean,
    preferredPath?: string,
  ): boolean {
    if (!this.#active || this.#closing) return false;
    const closeSet = new Set(paths);
    const { documents, activeDocument, buffers } = this.#snapshot;
    if (this.pendingInspectorWrites(paths).length) return false;
    const dirtyPaths = this.dirtyPaths();
    const dirty = documents.filter(tab => closeSet.has(tab.path) && dirtyPaths.includes(tab.path));
    if (dirty.length && !confirmDiscard(dirty)) return false;
    const first = documents.findIndex((tab) => closeSet.has(tab.path));
    const next = documents.filter((tab) => !closeSet.has(tab.path));
    const active =
      preferredPath && next.some((tab) => tab.path === preferredPath)
        ? preferredPath
        : activeDocument && closeSet.has(activeDocument)
          ? (next[Math.min(Math.max(first, 0), next.length - 1)]?.path ?? null)
          : activeDocument;
    for (const path of closeSet) this.#invalidate(path);
    for (const [owner,draft] of this.#inspectorDrafts) if (closeSet.has(draft.path)) this.#inspectorDrafts.delete(owner);
    this.#commit({
      inspectorDraftPaths: this.#snapshot.inspectorDraftPaths.filter(path => !closeSet.has(path)),
      documents: next,
      activeDocument: active,
      buffers: Object.fromEntries(
        Object.entries(buffers).filter(([path]) => !closeSet.has(path)),
      ),
    });
    return true;
  }
}
