import type { editor } from 'monaco-editor/esm/vs/editor/editor.api';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';

class ProjectModels {
  readonly authority = crypto.randomUUID();
  readonly models = new Set<editor.ITextModel>();
  #openPaths = new Set<string>();

  retainDocuments(documents: readonly { path: string }[]) {
    this.#openPaths = new Set(documents.map(({ path }) => path));
    for (const model of this.models) this.releaseIfClosed(model);
  }

  releaseIfClosed(model: editor.ITextModel) {
    if (!this.models.has(model) || this.#openPaths.has(model.uri.path.slice(1)) || model.isAttachedToEditor()) return;
    this.models.delete(model);
    model.dispose();
  }

  dispose() {
    for (const model of this.models) model.dispose();
    this.models.clear();
  }
}

const ProjectModelsContext = createContext<ProjectModels | null>(null);

/** Keep undo history and language-service inputs while their project tabs are open. */
export function ProjectSourceModels({ documents, children }: {
  documents: readonly { path: string }[];
  children: ReactNode;
}) {
  const [owner] = useState(() => new ProjectModels());
  useLayoutEffect(() => owner.retainDocuments(documents), [owner, documents]);
  useEffect(() => () => owner.dispose(), [owner]);
  return <ProjectModelsContext.Provider value={owner}>{children}</ProjectModelsContext.Provider>;
}

export function useProjectSourceModels() {
  return useContext(ProjectModelsContext);
}
