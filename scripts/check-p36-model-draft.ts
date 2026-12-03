import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { build } from 'vite';
import { ModelDraft } from '../studio/model/model-draft.ts';
import { ModelDraftSession } from '../studio/model/model-draft-session.ts';
import { ModelAuthoringService } from '../studio/model/model-authoring-service.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { type ModelRecipe } from '../studio/model/model-types.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';

const recipe: ModelRecipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:desk',
  name: 'Desk',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [{ id: 'parameter:width', value: 2 }],
  materials: [
    { id: 'material:wood', name: 'Wood', baseColor: [0.3, 0.2, 0.1, 1] },
  ],
  parts: [
    {
      id: 'part:top',
      name: 'Top',
      parentId: null,
      materialId: 'material:wood',
      geometry: {
        kind: 'box',
        size: [{ parameter: 'parameter:width' }, 0.1, 1],
      },
      transform: {
        translation: [0, 1, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const source = JSON.stringify(recipe); // Exact original bytes must survive undo.
const session = new ModelDraftSession();
const sessionRequest = {
  path: 'models/session.model.json',
  source,
  sourceHash: modelSourceHash(source),
  command: 'edit' as const,
  operations: [{ kind: 'model.rename', name: 'Session edit' }],
};
const sessionResult = session.transition(sessionRequest);
assert.equal(sessionResult.canUndo, true);
assert.equal(
  session.transition({
    ...sessionRequest,
    source: sessionResult.source,
    command: 'undo',
  }).source,
  source,
);
assert.equal(
  session.transition({ ...sessionRequest, command: 'redo' }).source,
  sessionResult.source,
);
assert.throws(
  () =>
    session.transition({
      ...sessionRequest,
      source: `${source}\n`,
      command: 'undo',
    }),
  /旧的模型草稿历史/u,
);
session.close(sessionRequest.path);
assert.throws(
  () => session.transition({ ...sessionRequest, command: 'undo' }),
  /旧的模型草稿历史/u,
);
const root = mkdtempSync(join(tmpdir(), 'forgepilot-p36-draft-'));
mkdirSync(join(root, 'models'));
const path = 'models/desk.model.json';
writeFileSync(join(root, path), source);
const service = new ModelAuthoringService(root);
const draft = new ModelDraft(source, modelSourceHash(source));
const width = (value: number) => [
  { kind: 'parameter.set', parameterId: 'parameter:width', value },
];
const rejects = (code: string, action: () => unknown) =>
  assert.throws(
    action,
    (e: unknown) =>
      e instanceof ModelDocumentError && e.diagnostic.code === code,
  );

assert.equal(draft.dirty, false);
draft.beginGesture();
for (let i = 0; i < 30; i++) draft.previewGesture(width(3 + i / 10));
assert.equal(draft.canUndo, false);
assert.equal(readFileSync(join(root, path), 'utf8'), source);
draft.commitGesture();
const expected = service.mutate('model.edit', {
  path,
  expectedSourceHash: modelSourceHash(source),
  operations: width(5.9),
});
assert.equal(draft.source, expected.after[0].content);
assert.equal(draft.dirty, true);
draft.undo();
assert.equal(draft.source, source);
assert.equal(draft.dirty, false);
assert.equal(draft.canUndo, false); // Thirty pointer updates are one undo entry.
draft.redo();
const edited = draft.source;
draft.beginGesture();
draft.previewGesture(width(8));
rejects('MODEL_PART_MISSING', () =>
  draft.previewGesture([{ kind: 'part.remove', partId: 'part:missing' }]),
);
draft.cancelGesture();
assert.equal(draft.source, edited);
rejects('MODEL_COMMAND_ARGUMENT', () =>
  draft.apply([
    { kind: 'part.update', partId: 'part:top', patch: { rendererHandle: 1 } },
  ]),
);
assert.equal(draft.source, edited);
assert.throws(() => draft.apply(width(-2)));
assert.equal(draft.source, edited);
assert.throws(() =>
  draft.apply([...width(7), { kind: 'part.remove', partId: 'part:missing' }]),
);
assert.equal(draft.source, edited);

// A save acknowledgement may arrive after a later edit; never overwrite the later draft.
const save = draft.prepareSave();
draft.apply(width(9));
draft.acknowledgeSave(save, modelSourceHash(save.source));
assert.equal(draft.dirty, true);
assert.equal(draft.baseHash, modelSourceHash(edited));
draft.undo();
assert.equal(draft.source, edited);
assert.equal(draft.dirty, false);
rejects('MODEL_SOURCE_CONFLICT', () =>
  draft.acknowledgeSave(save, modelSourceHash(save.source)),
);
rejects('MODEL_SOURCE_CONFLICT', () =>
  draft.reload(source, modelSourceHash(source), 'stale-hash'),
);
assert.equal(draft.source, edited);
draft.reload(source, modelSourceHash(source), draft.baseHash);
assert.equal(draft.canUndo, false);
assert.equal(draft.dirty, false);
draft.apply(width(4));
rejects('MODEL_DRAFT_DIRTY', () =>
  draft.reload(source, modelSourceHash(source), draft.baseHash),
);
assert.notEqual(draft.source, source);
draft.undo();
draft.apply(width(6));
assert.equal(draft.canRedo, false);
draft.beginGesture();
rejects('MODEL_GESTURE_ACTIVE', () => draft.prepareSave());
rejects('MODEL_GESTURE_ACTIVE', () => draft.undo());
draft.cancelGesture();
assert.equal(readFileSync(join(root, path), 'utf8'), source);

// Failed IO can be retried, but cannot acknowledge an unrelated/old save.
const failedSave = draft.prepareSave();
rejects('MODEL_SAVE_ACTIVE', () => draft.prepareSave());
draft.rejectSave(failedSave);
const retrySave = draft.prepareSave();
rejects('MODEL_SOURCE_CONFLICT', () =>
  draft.acknowledgeSave(failedSave, 'wrong'),
);
draft.acknowledgeSave(retrySave, modelSourceHash(retrySave.source));
assert.equal(draft.dirty, false);
for (let i = 0; i < 150; i++) draft.apply(width(10 + i));
let undoCount = 0;
while (draft.canUndo) {
  draft.undo();
  undoCount++;
}
assert.equal(undoCount, 128);

// Bundle the actual controller for a browser and execute with no Node globals.
// This is not a rendered UI test; it proves the shared reducer's renderer boundary.
const bundleRoot = join(root, 'browser');
await build({
  configFile: false,
  logLevel: 'error',
  build: {
    outDir: bundleRoot,
    emptyOutDir: false,
    minify: false,
    target: 'es2022',
    lib: {
      entry: resolve('studio/model/model-draft.ts'),
      name: 'ForgePilotModelDraft',
      formats: ['iife'],
      fileName: () => 'draft.js',
    },
  },
});
const browserContext = {
  TextEncoder,
  structuredClone,
  initialSource: source,
  initialHash: modelSourceHash(source),
  operations: width(5.9),
  output: '',
};
runInNewContext(
  `${readFileSync(join(bundleRoot, 'draft.js'), 'utf8')}\n` +
    'const draft = new ForgePilotModelDraft.ModelDraft(initialSource, initialHash); draft.apply(operations); output = draft.source;',
  browserContext,
  { timeout: 5000 },
);
assert.equal(browserContext.output, expected.after[0].content);
console.log(
  JSON.stringify({
    gate: 'P36 model draft',
    semanticByteParity: true,
    gestureCoalescing: true,
    exactUndoRedo: true,
    atomicInvalidEdit: true,
    asynchronousSavePreservesNewerDraft: true,
    staleAcknowledgementRejected: true,
    reloadDirtyProtection: true,
    filesystemUnchanged: true,
    boundedHistory: true,
    browserBundleByteParity: true,
    result: 'passed',
  }),
);
