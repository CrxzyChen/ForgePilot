import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { planModelKnowledgeUpgrade } from '../studio/project/model-knowledge-plan.ts';

const scratch = mkdtempSync(join(tmpdir(), 'p38-knowledge-plan-'));
const root = join(scratch, 'project');
mkdirSync(root);
const original = '# My own project rules\r\nDo not replace these.\r\n';
writeFileSync(join(root, 'AGENTS.md'), original);
const templates = resolve('templates');
const initial = planModelKnowledgeUpgrade(root, templates);
assert.equal(initial.changed, false);
// Preserve the original 13-file inventory and explicitly cover the two additions.
const additions = ['water.md', 'landscape.md'].map(name =>
  '.agents/skills/author-static-model/references/' + name);
assert.equal(initial.files.filter(file => !additions.includes(file.path)).length, 13);
assert.deepEqual(initial.files.filter(file => additions.includes(file.path)).map(file => file.path).sort(), additions.sort());
assert.equal(initial.files.length, 15);
for (const file of initial.files.filter((file) =>
  file.path.includes('/references/'),
)) {
  assert.equal(
    file.candidateContent,
    readFileSync(join(templates, '3d/files', file.path), 'utf8'),
  );
}
const experiencePath = '.agents/skills/refine-static-assets/SKILL.md';
assert.equal(
  initial.files.find((file) => file.path === experiencePath)!.candidateContent,
  readFileSync(join(templates, '3d/files', experiencePath), 'utf8'),
);
assert(
  !initial.files.some(
    (file) => file.path === '.agents/skills/author-stylized-head/SKILL.md',
  ),
);
assert.ok(initial.files.every((file) => file.status === 'missing'));
assert.deepEqual(planModelKnowledgeUpgrade(root, templates), initial);
assert.equal(readFileSync(join(root, 'AGENTS.md'), 'utf8'), original);
const owned = '.agents/skills/author-static-model/SKILL.md';
mkdirSync(join(root, '.agents/skills/author-static-model'), {
  recursive: true,
});
writeFileSync(join(root, owned), 'User-authored modeling instructions');
const conflict = planModelKnowledgeUpgrade(root, templates);
assert.deepEqual(conflict.conflicts, [owned]);
assert.notEqual(conflict.revision, initial.revision);
assert.equal(
  readFileSync(join(root, owned), 'utf8'),
  'User-authored modeling instructions',
);
writeFileSync(
  join(root, owned),
  initial.files.find((file) => file.path === owned)!.candidateContent,
);
assert.equal(
  planModelKnowledgeUpgrade(root, templates).files.find(
    (file) => file.path === owned,
  )!.status,
  'current',
);
writeFileSync(join(root, 'AGENTS.md'), `${original}New rule\n`);
assert.notEqual(
  planModelKnowledgeUpgrade(root, templates).revision,
  conflict.revision,
);
const outside = join(scratch, 'outside');
mkdirSync(join(root, '.agents/skills/refine-static-assets'), {
  recursive: true,
});
writeFileSync(
  join(root, experiencePath),
  'Project-specific reference workflow.',
);
assert(
  planModelKnowledgeUpgrade(root, templates).conflicts.includes(experiencePath),
);
assert.equal(
  readFileSync(join(root, experiencePath), 'utf8'),
  'Project-specific reference workflow.',
);
const stylePath =
  '.agents/skills/model-art-direction/references/STYLE_GUIDE.md';
mkdirSync(join(root, '.agents/skills/model-art-direction/references'), {
  recursive: true,
});
writeFileSync(join(root, stylePath), 'User style: warm clay, no cyan palette.');
const customStyle = planModelKnowledgeUpgrade(root, templates);
assert(customStyle.conflicts.includes(stylePath));
assert.equal(
  readFileSync(join(root, stylePath), 'utf8'),
  'User style: warm clay, no cyan palette.',
);
mkdirSync(outside);
symlinkSync(outside, join(root, 'models'), 'junction');
assert.throws(
  () => planModelKnowledgeUpgrade(root, templates),
  /模型事务路径不安全/u,
);
console.log(
  JSON.stringify({
    gate: 'P38 model knowledge read-only plan',
    deterministic: true,
    customInstructionsPreserved: true,
    conflictsReported: true,
    junctionRejected: true,
    applicationValidated: false,
    result: 'passed',
  }),
);
