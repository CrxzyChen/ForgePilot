import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
// @ts-expect-error Monaco does not declare its internal standalone service API.
import { StandaloneServices } from 'monaco-editor/esm/vs/editor/standalone/browser/standaloneServices';
// @ts-expect-error Monaco does not declare its internal service token.
import { ICodeEditorService } from 'monaco-editor/esm/vs/editor/browser/services/codeEditorService';
import { version } from 'monaco-editor/package.json';

type DiffRegistry = {
  _diffEditors: Record<string, monaco.editor.IDiffEditor>;
  _onDiffEditorRemove: { fire: (editor: monaco.editor.IDiffEditor) => void };
};

type DiffDisposal = {
  _store: {
    _toDispose: Set<monaco.IDisposable>;
    deleteAndLeak: (value: monaco.IDisposable) => void;
  };
  _contextKeyService: monaco.IDisposable;
};

/** Own the registry entry omitted by the installed Monaco 0.52.2 disposer.
 * The removal event also releases the standalone keybinding DOM listeners.
 * Its parent context must outlive inner editor disposal: disposed parent scopes
 * ignore child-context removal, leaving those entries in the global service.
 * Keep this compatibility boundary local; never change dependency files or
 * remove entries belonging to another mounted editor. Recheck on upgrades.
 */
export function createOwnedDiffEditor(
  host: HTMLElement,
  options: monaco.editor.IStandaloneDiffEditorConstructionOptions,
) {
  const service = StandaloneServices.get(ICodeEditorService) as DiffRegistry;
  if (
    version !== '0.52.2' ||
    !service._diffEditors ||
    typeof service._onDiffEditorRemove?.fire !== 'function'
  ) {
    throw new Error('Unsupported Monaco diff ownership contract');
  }
  const editor = monaco.editor.createDiffEditor(host, options);
  const { _store: store, _contextKeyService: parentContext } =
    editor as typeof editor & DiffDisposal;
  const removeRegistration = () => {
    const id = editor.getId();
    if (service._diffEditors[id] === editor) {
      delete service._diffEditors[id];
      service._onDiffEditorRemove.fire(editor);
    }
  };
  if (
    !(store?._toDispose instanceof Set) ||
    typeof store.deleteAndLeak !== 'function' ||
    typeof parentContext?.dispose !== 'function' ||
    !store._toDispose.has(parentContext)
  ) {
    try {
      editor.dispose();
    } finally {
      removeRegistration();
    }
    throw new Error('Unsupported Monaco diff disposal contract');
  }
  let disposed = false;
  return {
    editor,
    dispose() {
      if (disposed) return;
      disposed = true;
      // Transfer this one scope to the owner until every child has retired.
      store.deleteAndLeak(parentContext);
      try {
        editor.dispose();
      } finally {
        try {
          parentContext.dispose();
        } finally {
          removeRegistration();
        }
      }
    },
  };
}
