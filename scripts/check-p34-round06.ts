import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { round06Documents, round06Phases, round06Journeys, round06ImportFormats } from '../lib/round06.ts';

const root = resolve(import.meta.dirname, '..');
const read = (file: string) => readFileSync(resolve(root, file), 'utf8');
for (const doc of round06Documents) assert.ok(read(doc.file).length > 100);
const readDocument = (file: string) => {
  assert.ok(round06Documents.some((document) => document.file === file));
  return read(file);
};
const spec = readDocument('docs/rounds/ROUND-06-MODEL-AUTHORING.md');
const checklist = readDocument('docs/rounds/ROUND-06-CHECKLIST.md');
const observation = readDocument('docs/testing/ROUND-06-HUMAN-OBSERVATION.md');
const template = JSON.parse(
  readDocument('docs/testing/ROUND-06-OBSERVATION-RESULT.template.json'),
);
const ids = new Set<string>();
assert.equal(round06Phases.length, 7);
for (const phase of round06Phases) {
  assert.ok(spec.includes(`### ${phase.code} —`));
  assert.ok(checklist.includes(`## ${phase.code} —`));
  assert.match(observation, new RegExp(`\\|\\s*${phase.code}\\s*\\|`, 'u'));
  for (const task of phase.tasks) {
    assert.ok(task.id && !ids.has(task.id));
    ids.add(task.id);
    assert.ok(
      checklist.includes(
        `- [${task.done ? 'x' : ' '}] ${task.id} ${task.label}`,
      ),
    );
  }
  if (phase.kind !== 'preparation') {
    if (phase.status === 'completed') {
      assert.ok(phase.tasks.every((task) => task.done));
      assert.ok(
        read(`docs/testing/${phase.code}-ACCEPTANCE.md`).includes(
          'npm run check',
        ),
      );
    } else assert.ok(phase.tasks.some((task) => !task.done));
  }
}
assert.equal(ids.size, 45);
assert.equal(round06Phases.filter((p) => p.kind === 'preparation').length, 1);
for (const token of [
  'sourceHash',
  'idempotencyKey',
  'quaternion',
  'GLB',
  'ChangeSet',
  'P33',
  'NOT_RUN',
  '250',
  '100k',
  '960×640',
  '150%',
  '内置 Copilot',
  '不代表整轮建模工作流已完成',
]) {
  assert.ok(spec.includes(token), `Missing R6 contract: ${token}`);
}
for (const journey of round06Journeys) {
  assert.ok(observation.includes(`## Journey ${journey.id} —`));
  assert.equal(journey.result, 'NOT_RUN');
  assert.equal(journey.evidenceCount, 0);
}
assert.deepEqual(
  template.journeys.map((j: { id: string; result: string }) => [
    j.id,
    j.result,
  ]),
  round06Journeys.map((j) => [j.id, j.result]),
);
assert.equal(template.issues.blocker, null);
assert.equal(template.issues.high, null);
assert.equal(template.releaseDecision, 'NOT_RUN');
assert.equal(template.ownerAcceptance, null);
const importContract = read('docs/rounds/ROUND-06-MODEL-IMPORT.md');
assert.ok(
  round06Documents.some((doc) => doc.file.endsWith('ROUND-06-MODEL-IMPORT.md')),
);
for (const format of round06ImportFormats) {
  assert.match(
    importContract,
    new RegExp(
      `\\|\\s*${format.format.replace('.', '\\.')}\\s*\\|\\s*${format.scope}\\s*\\|[^\\n]+\\|\\s*${format.status}\\s*\\|`,
      'u',
    ),
  );
  const result = template.importFormats.find(
    (row: { format: string }) => row.format === format.format,
  );
  assert.ok(result);
  assert.equal(result.result, format.status);
  assert.equal(result.evidence.length, 0);
  if (format.scope === 'R6 必须') {
    assert.equal(result.scope, 'required');
    assert.deepEqual(result.fixtureHashes, []);
    for (const step of [
      'inspect',
      'edit',
      'reimport',
      'copilot',
      'runtime',
      'package',
    ])
      assert.equal(result[step], 'NOT_RUN');
  } else assert.equal(result.scope, 'deferred');
}
assert.deepEqual(
  round06ImportFormats
    .filter((row) => row.scope === 'R6 必须')
    .map((row) => row.format),
  ['GLB', 'glTF', 'OBJ'],
);
assert.equal(template.importFormats.length, round06ImportFormats.length);
for (const token of [
  'dependencyHashes',
  'partMapping',
  'converted_with_warnings',
  'extensionsRequired',
  'sourceRef',
  'expectedSourceHash',
  'idempotencyKey',
  '128 MiB',
  '256 MiB',
  'fixtureHashes',
  '不能全部由本导出器生成',
])
  assert.ok(
    importContract.includes(token),
    `Missing import contract: ${token}`,
  );
for (let item = 6; item <= 10; item++)
  assert.ok(ids.has(`P37-${String(item).padStart(2, '0')}`));
assert.ok(observation.includes('importFormats'));
const copilotContract = read('docs/rounds/ROUND-06-COPILOT-MODELS.md');
assert.ok(
  round06Documents.some((doc) =>
    doc.file.endsWith('ROUND-06-COPILOT-MODELS.md'),
  ),
);
for (const token of [
  'OpenAI',
  'model/list',
  'nextCursor',
  'supportedReasoningEfforts',
  'defaultReasoningEffort',
  'inputModalities',
  'fetchedAt',
  'turn/start',
  'catalogRevision',
  '60 秒',
  'NOT_RUN',
  '单个进行中的请求',
])
  assert.ok(
    copilotContract.includes(token),
    `Missing Copilot control contract: ${token}`,
  );
for (let item = 6; item <= 10; item++)
  assert.ok(ids.has(`P38-${String(item).padStart(2, '0')}`));
assert.equal(template.copilotModels.providerScope, 'OpenAI');
for (const key of [
  'catalog',
  'refresh',
  'effort',
  'turnBinding',
  'goalAndResume',
  'electron',
  'liveAccount',
])
  assert.equal(template.copilotModels[key], 'NOT_RUN');
assert.deepEqual(template.copilotModels.evidence, []);
assert.equal(template.copilotModels.catalogFetchedAt, null);
assert.ok(observation.includes('copilotModels'));
assert.ok(read('docs/MVP.md').includes('0025-ai-native-model-resources.md'));
console.log(
  JSON.stringify({
    gate: 'P34 Round 06 planning contract',
    phases: 7,
    checklistItems: 45,
    productItems: 40,
    copilotModelControl: 'OpenAI / NOT_RUN',
    requiredImportFormats: ['GLB', 'glTF', 'OBJ'],
    independentJourneys: 'NOT_RUN',
    result: 'passed',
    implementationValidated: false,
  }),
);
