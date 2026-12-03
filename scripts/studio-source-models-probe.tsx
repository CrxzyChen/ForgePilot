import React, { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { SourceEditor } from '../studio/electron/renderer/SourceEditor.tsx';
import { ProjectSourceModels } from '../studio/electron/renderer/project-source-models.tsx';

async function verifySourceModelProjects() {
  const cases: string[] = [];
  function check(label: string, condition: boolean) {
    if (!condition) throw Error(label);
    cases.push(label);
  }
  const root = createRoot(document.getElementById('root')!);
  const files: Record<string, string> = {
    'A.ts': '// unique A',
    'B.ts': '// starter',
    'C.ts': '// starter',
    'helper.ts': 'export const score = 7;',
    'scene.ts': "import {score} from './helper';\nexport const start = score;",
  };
  const saves: { path: string; text: string }[] = [];
  function show(project: string, path: string, paths = Object.keys(files)) {
    flushSync(() => root.render(
      <StrictMode>
        <ProjectSourceModels key={project} documents={paths.map((value) => ({ path: value }))}>
          <SourceEditor path={path} source={files[path]} dirty externalEditsUndoable
            onDiagnostics={() => {}} onChange={(text) => { files[path] = text; }}
            onSave={() => saves.push({ path, text: files[path] })} />
        </ProjectSourceModels>
      </StrictMode>,
    ));
    return monaco.editor.getEditors()[0]!;
  }
  async function diagnostics(model: monaco.editor.ITextModel) {
    const worker = await monaco.languages.typescript.getTypeScriptWorker();
    const service = await worker(model.uri);
    const rows = await service.getSemanticDiagnostics(model.uri.toString());
    return rows.map((row) => row.code);
  }

  try {
    show('first', 'A.ts');
    show('first', 'B.ts');
    const editor = show('first', 'C.ts');
    check('equal adjacent source texts show the selected file', editor.getValue() === '// starter');
    editor.executeEdits('typing', [{ range: new monaco.Range(1, 1, 1, 1), text: 'X' }]);
    editor.pushUndoStop();
    await editor.getAction('studio.source.save')!.run();
    check('save submits only the active draft', saves.length === 1 && saves[0].path === 'C.ts' &&
      saves[0].text === 'X// starter' && files['A.ts'] === '// unique A' && files['B.ts'] === '// starter');
    const draft = editor.getModel()!;
    show('first', 'B.ts');
    const restored = show('first', 'C.ts');
    check('open tab retains its model', restored.getModel() === draft);
    restored.trigger('keyboard', 'undo', null);
    check('undo survives tab switches', files['C.ts'] === '// starter');
    restored.trigger('keyboard', 'redo', null);
    check('redo survives tab switches', files['C.ts'] === 'X// starter');
    show('first', 'B.ts');
    files['C.ts'] = '// external edit';
    const refreshed = show('first', 'C.ts');
    check('inactive tab reconciles the current source', refreshed.getValue() === '// external edit');
    refreshed.trigger('keyboard', 'undo', null);
    check('external editor edits stay undoable', files['C.ts'] === 'X// starter');

    const helper = show('first', 'helper.ts').getModel()!;
    const scene = show('first', 'scene.ts').getModel()!;
    check('project imports resolve within the project', (await diagnostics(scene)).length === 0);
    show('first', 'scene.ts', ['scene.ts']);
    check('closing a tab disposes its model', helper.isDisposed());
    check('closed source leaves the worker', (await diagnostics(scene)).includes(2307));
    show('first', 'helper.ts');
    const second = show('second', 'scene.ts', ['scene.ts']).getModel()!;
    check('project switch retires the old namespace', second.uri.authority !== scene.uri.authority &&
      !monaco.editor.getModels().some((model) => model.uri.authority === scene.uri.authority));
    check('another project cannot satisfy an import', (await diagnostics(second)).includes(2307));
    show('second', 'helper.ts');
    show('second', 'scene.ts');
    check('new project resolves its own helper', (await diagnostics(second)).length === 0);
  } finally {
    flushSync(() => root.unmount());
  }
  check('closing the project retires all project models', monaco.editor.getModels().length === 0);
  return cases;
}

Object.assign(window, { verifySourceModelProjects });
