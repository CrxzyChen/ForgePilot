import assert from 'node:assert/strict';
import { ModelImportPreviewRequests } from '../studio/electron/model-import-preview-requests.ts';

const requests = new ModelImportPreviewRequests();
const tasks: {
  resolve: (value: never) => void;
  reject: (error: Error) => void;
  signal: AbortSignal;
  progress: (phase: 'reading' | 'building') => void;
}[] = [];
const owner = {
  readImportedModelPreview(
    _id: string,
    _hash: string,
    options: {
      signal?: AbortSignal;
      onProgress?: (phase: 'reading' | 'building') => void;
    },
  ) {
    return new Promise<never>((resolve, reject) => {
      const task = {
        resolve,
        reject,
        signal: options.signal!,
        progress: options.onProgress!,
      };
      tasks.push(task);
    });
  },
};
const other = { ...owner };
const input = {
  requestId: 'preview-one',
  importId: 'import:box',
  expectedDescriptorHash: 'a'.repeat(64),
};
const phases: string[] = [];
let current = true;
const run = requests.run(
  owner,
  input,
  () => current,
  (event) => phases.push(event.phase),
);
tasks[0].progress('reading');
assert.deepEqual(phases, ['reading']);
await assert.rejects(
  requests.run(
    owner,
    input,
    () => true,
    () => {},
  ),
  /already active/,
);
assert.equal(requests.cancel(other, input.requestId), false);
assert.equal(tasks[0].signal.aborted, false);
assert.equal(requests.cancel(owner, input.requestId), true);
assert.equal(tasks[0].signal.aborted, true);
tasks[0].progress('building');
assert.deepEqual(phases, ['reading']);
tasks[0].resolve({} as never);
await assert.rejects(run, /cancelled|changed/);
assert.equal(requests.cancel(owner, input.requestId), false);
const stale = requests.run(
  owner,
  input,
  () => current,
  (event) => phases.push(event.phase),
);
current = false;
tasks[1].progress('building');
tasks[1].resolve({} as never);
await assert.rejects(stale, /changed/);
assert.deepEqual(phases, ['reading']);
const a = requests.run(
  owner,
  input,
  () => true,
  () => {},
);
const b = requests.run(
  other,
  { ...input, requestId: 'preview-two' },
  () => true,
  () => {},
);
await assert.rejects(
  requests.run(
    owner,
    { ...input, requestId: 'preview-three' },
    () => true,
    () => {},
  ),
  /Two/,
);
requests.cancel(owner, input.requestId);
assert.equal(tasks[3].signal.aborted, false);
tasks[2].reject(new Error('stopped'));
tasks[3].resolve({ ok: true } as never);
await assert.rejects(a, /stopped/);
assert.deepEqual(await b, { ok: true });
for (const invalid of [
  null,
  {},
  { ...input, requestId: '../x' },
  { ...input, expectedDescriptorHash: 'bad' },
  { ...input, importId: 12 },
])
  await assert.rejects(
    requests.run(
      owner,
      invalid as never,
      () => true,
      () => {},
    ),
    /Invalid/,
  );
console.log(
  'PASS preview request ownership, progress isolation, cancellation, stale workspace results, duplicate IDs, limits and input validation.',
);

let inspectedSource: Record<string, unknown> | null = null;
const inspector = {
  inspectImportedModel(
    requestId: string,
    source: Record<string, unknown>,
    options: {
      signal?: AbortSignal;
      onProgress?: (phase: 'reading' | 'building') => void;
    },
  ) {
    inspectedSource = source;
    return owner.readImportedModelPreview(requestId, '', options);
  },
};
const inspection = {
  requestId: 'inspect-one',
  source: {
    importId: 'import:new',
    modelId: 'model:new',
    resourceId: 'asset:new',
    sourcePath: 'incoming/model.glb',
    files: ['incoming/model.glb'],
  },
};
const inspectEvents: unknown[] = [];
current = true;
const inspectionTaskIndex = tasks.length;
const pendingInspection = requests.inspect(
  inspector,
  inspection,
  () => current,
  (event) => inspectEvents.push(event),
);
const pendingPreview = requests.run(
  owner,
  input,
  () => true,
  () => {},
);
await assert.rejects(
  requests.inspect(
    inspector,
    { ...inspection, requestId: 'third' },
    () => true,
    () => {},
  ),
  /Two/,
);
await assert.rejects(
  requests.run(
    owner,
    { ...input, requestId: inspection.requestId },
    () => true,
    () => {},
  ),
  /already active/,
);
inspection.source.files.push('not-selected.glb');
assert.deepEqual(inspectedSource, {
  ...inspection.source,
  files: ['incoming/model.glb'],
});
tasks[inspectionTaskIndex].progress('reading');
assert.deepEqual(inspectEvents, [
  { requestId: 'inspect-one', phase: 'reading' },
]);
assert.equal(requests.cancel(owner, 'inspect-one'), false);
current = false;
tasks[inspectionTaskIndex].progress('building');
tasks[inspectionTaskIndex].resolve({} as never);
tasks[inspectionTaskIndex + 1].resolve({} as never);
await assert.rejects(pendingInspection, /changed/);
await pendingPreview;
assert.equal(inspectEvents.length, 1);
inspection.source.files.pop();
const cancelledIndex = tasks.length;
const cancelledInspection = requests.inspect(
  inspector,
  inspection,
  () => true,
  () => {},
);
assert.equal(requests.cancel(inspector, inspection.requestId), true);
assert(tasks[cancelledIndex].signal.aborted);
tasks[cancelledIndex].resolve({} as never);
await assert.rejects(cancelledInspection, /cancelled/);
const acceptedIndex = tasks.length;
const acceptedInspection = requests.inspect(
  inspector,
  inspection,
  () => true,
  () => {},
);
tasks[acceptedIndex].resolve({ status: 'preview' } as never);
assert.deepEqual(await acceptedInspection, { status: 'preview' });
for (const invalid of [
  null,
  {},
  { ...inspection, requestId: '../bad' },
  { ...inspection, source: { ...inspection.source, files: [] } },
  { ...inspection, source: { ...inspection.source, files: ['a.glb'] } },
  {
    ...inspection,
    source: { ...inspection.source, files: Array(257).fill('a.glb') },
  },
  { ...inspection, source: { ...inspection.source, modelId: 'not-semantic' } },
  {
    ...inspection,
    source: { ...inspection.source, inspectorExecutable: 'untrusted.exe' },
  },
]) {
  await assert.rejects(
    requests.inspect(
      inspector,
      invalid as never,
      () => true,
      () => {},
    ),
    /Invalid/,
  );
}
console.log(
  'PASS preimport inspection request ownership, shared limit/IDs, immutable selection, late results, cancellation and input validation.',
);

const selection = {
  requestId: 'select-one',
  importId: 'import:selected',
  modelId: 'model:selected',
  resourceId: 'asset:selected',
};
let workerCalls = 0;
const selector = {
  async inspectSelectedModel(
    _requestId: string,
    selectedFile: string,
    identity: unknown,
  ) {
    workerCalls++;
    return { selectedFile, identity } as never;
  },
};
let finishChoice!: (file: string | null) => void;
const choose = () =>
  new Promise<string | null>((resolve) => {
    finishChoice = resolve;
  });
const selected = requests.select(
  selector,
  selection,
  () => true,
  choose,
  () => {},
);
await assert.rejects(
  requests.select(
    selector,
    { ...selection, requestId: 'second' },
    () => true,
    async () => {
      throw new Error('must not open');
    },
    () => {},
  ),
  /selection is already active/,
);
assert(requests.cancel(selector, selection.requestId));
finishChoice('D:/external/model.glb');
await assert.rejects(selected, /cancelled/);
assert.equal(workerCalls, 0);
current = true;
const staleChoice = requests.select(
  selector,
  selection,
  () => current,
  choose,
  () => {},
);
current = false;
finishChoice('D:/external/model.glb');
await assert.rejects(staleChoice, /changed/);
assert.equal(workerCalls, 0);
assert.equal(
  await requests.select(
    selector,
    selection,
    () => true,
    async () => null,
    () => {},
  ),
  null,
);
assert.equal(workerCalls, 0);
const choiceInput = { ...selection };
const successfulChoice = requests.select(
  selector,
  choiceInput,
  () => true,
  choose,
  () => {},
);
choiceInput.modelId = 'model:mutated';
finishChoice('D:/external/model.glb');
assert.deepEqual(await successfulChoice, {
  selectedFile: 'D:/external/model.glb',
  identity: {
    importId: selection.importId,
    modelId: selection.modelId,
    resourceId: selection.resourceId,
  },
});
for (const invalid of [
  null,
  {},
  { ...selection, selectedFile: 'D:/secret' },
  { ...selection, requestId: '../bad' },
  { ...selection, modelId: 'bad' },
]) {
  await assert.rejects(
    requests.select(
      selector,
      invalid as never,
      () => true,
      async () => {
        throw new Error('must not open');
      },
      () => {},
    ),
    /Invalid/,
  );
}
assert.equal(workerCalls, 1);
console.log(
  'PASS trusted file selection cancellation, workspace ownership, duplicate picker prevention, immutable identity and renderer path rejection.',
);

const resourceOwner = {
  readModelResourcePreview(
    _requestId: string,
    id: string,
    hash: string,
    options: {
      signal?: AbortSignal;
      onProgress?: (phase: 'reading' | 'building') => void;
    } = {},
  ) {
    return owner.readImportedModelPreview(id, hash, options);
  },
};
const resourceInput = {
  requestId: 'resource-one',
  resourceId: 'mesh:one',
  expectedArtifactHash: 'b'.repeat(64),
};
let resourceCurrent = true;
const resourceEvents: string[] = [];
const resourceTaskIndex = tasks.length;
const resourceRun = requests.resource(
  resourceOwner,
  resourceInput,
  () => resourceCurrent,
  (event) => resourceEvents.push(event.phase),
);
const resourceTask = tasks[resourceTaskIndex];
resourceTask.progress('reading');
assert.deepEqual(resourceEvents, ['reading']);
await assert.rejects(
  requests.resource(
    resourceOwner,
    resourceInput,
    () => true,
    () => {},
  ),
  /already active/,
);
assert.equal(requests.cancel(owner, resourceInput.requestId), false);
assert.equal(resourceTask.signal.aborted, false);
resourceCurrent = false;
resourceTask.progress('building');
assert.deepEqual(resourceEvents, ['reading']);
resourceTask.resolve({} as never);
await assert.rejects(resourceRun, /workspace changed/);
resourceCurrent = true;
const cancelIndex = tasks.length;
const cancelledResource = requests.resource(
  resourceOwner,
  resourceInput,
  () => resourceCurrent,
  () => {},
);
assert.equal(requests.cancel(resourceOwner, resourceInput.requestId), true);
assert.equal(tasks[cancelIndex].signal.aborted, true);
tasks[cancelIndex].resolve({} as never);
await assert.rejects(cancelledResource, /cancelled/);
for (const invalid of [
  { ...resourceInput, projectRoot: 'D:/other-project' },
  { ...resourceInput, expectedArtifactHash: 'bad' },
  { ...resourceInput, resourceId: '../file' },
])
  await assert.rejects(
    requests.resource(
      resourceOwner,
      invalid,
      () => true,
      () => {},
    ),
    /Invalid/,
  );
const retryIndex = tasks.length;
const retriedResource = requests.resource(
  resourceOwner,
  resourceInput,
  () => true,
  () => {},
);
tasks[retryIndex].resolve({} as never);
await retriedResource;
console.log(
  'PASS resource preview ownership, progress isolation, stale workspace suppression, cancellation, identity validation and retry.',
);
