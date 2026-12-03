import { validateSourceHandoff, type SourceHandoff } from '../../../../contracts/source-handoff.ts';
import type { DocumentSession } from './document-session.ts';
import type { EditorBuffer } from './editor-save-state.ts';

export type SourceChoice = 'save' | 'saved' | 'cancel';
export type SourceChoicePrompt = { action: string; dirty: number; pending: boolean };
export type SourceSaveResult = boolean | { source: string };
type Ports = {
  choose(prompt: SourceChoicePrompt): Promise<SourceChoice>;
  save(path: string, buffer: EditorBuffer): Promise<SourceSaveResult>;
};

/** One cold launch/build at a time. Does not own buffers, persistence or runtime state. */
export class SourceHandoffCoordinator {
  #operation?: AbortController;
  cancel(): void { this.#operation?.abort(); }
  async run<T>(session: DocumentSession, root: string, action: string, ports: Ports,
    dispatch: (source: SourceHandoff) => Promise<T>): Promise<T | undefined> {
    if (this.#operation) throw Error('SOURCE_HANDOFF_BUSY');
    const controller = new AbortController();
    this.#operation = controller;
    const initial = Object.entries(session.getSnapshot().buffers).map(([path, buffer]) =>
      ({ path, buffer, generation: session.generation(path) }));
    const fields = session.inspectorDrafts.map(draft => ({draft, generation:session.generation(draft.path)}));
    const validation = session.pendingValidation && !session.pendingValidation.settled ? session.pendingValidation : null;
    const dirty = session.dirtyPaths().length;
    const current = () => {
      if (controller.signal.aborted || initial.some(({ path, generation }) => !session.isCurrent(path, generation)) ||
        fields.some(({draft,generation}) => !session.isCurrent(draft.path,generation)))
        throw Error('SOURCE_HANDOFF_CANCELLED');
    };
    try {
      if (initial.length > 256) throw Error('SOURCE_HANDOFF_LIMIT');
      const choice = dirty || session.saving || (validation && !validation.settled)
        ? await ports.choose({ action, dirty, pending: session.saving || !!(validation && !validation.settled) }) : 'saved';
      current();
      if (choice === 'cancel') return;
      if (choice === 'save') {
        await session.waitForIdle(controller.signal);
        current();
        const drafts = session.inspectorDrafts;
        if (drafts.length !== fields.length || fields.some(({draft}) => !drafts.some(now => now.revision === draft.revision)))
          throw Error('SOURCE_HANDOFF_CHANGED');
        if (drafts.length && !await session.saveInspectorDrafts()) throw Error('SOURCE_HANDOFF_SAVE_REJECTED');
        current();
        if (validation && (!validation.settled || validation.resultSource === null || session.pendingValidation !== validation))
          throw Error('SOURCE_HANDOFF_VALIDATION');
        const buffers = session.getSnapshot().buffers;
        if (Object.keys(buffers).length !== initial.length || initial.some(({ path, buffer }) => {
          const expected = validation?.path === path ? validation.resultSource : buffer.source;
          return buffers[path]?.source !== expected || buffers[path]?.externalConflict;
        })) throw Error('SOURCE_HANDOFF_CHANGED');
        const selected = Object.entries(buffers);
        const acknowledged = new Map(selected.map(([path, buffer]) => [path, buffer.source]));
        for (const [path, buffer] of selected) {
          current();
          if (buffer.externalConflict) throw Error('SOURCE_HANDOFF_CONFLICT');
          if (buffer.source !== buffer.savedSource) {
            const saved = await ports.save(path, buffer);
            if (!saved) throw Error('SOURCE_HANDOFF_SAVE_REJECTED');
            // Only the persistence receipt may acknowledge a normalized source.
            if (typeof saved === 'object') acknowledged.set(path, saved.source);
          }
        }
        current();
        // A save receipt cannot acknowledge typing, new validation or a new document after selection.
        const latest = session.getSnapshot().buffers;
        if (session.saving || session.inspectorDrafts.length || (session.pendingValidation && !session.pendingValidation.settled) ||
            Object.keys(latest).length !== selected.length || selected.some(([path]) => {
              const now = latest[path];
              return !now || now.externalConflict || now.source !== now.savedSource ||
                now.source !== acknowledged.get(path);
            })) throw Error('SOURCE_HANDOFF_CHANGED');
      } else if (session.saving) {
        // Do not guess which side of an in-flight write “saved” means.
        throw Error('SOURCE_HANDOFF_SAVE_PENDING');
      }
      current();
      const files = choice === 'saved'
        ? initial.map(({ path, buffer }) => ({ path, hash: buffer.baseHash }))
        : Object.entries(session.getSnapshot().buffers).map(([path, buffer]) => ({ path, hash: buffer.baseHash }));
      const source: SourceHandoff = { version: 'studio-source-handoff/1', projectRoot: root, files };
      validateSourceHandoff(source);
      return await dispatch(source);
    } finally { if (this.#operation === controller) this.#operation = undefined; }
  }
}
