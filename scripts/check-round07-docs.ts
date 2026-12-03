import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { round07Phases, round07Documents } from '../lib/round07.ts';

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const checklist = read('docs/rounds/ROUND-07-CHECKLIST.md');
const entries = [...checklist.matchAll(/^- \[([ x])\] (P\d+-\d+) /gm)];
assert.equal(entries.length, 28);
assert.equal(new Set(entries.map((entry) => entry[2])).size, 28);
const tasks = round07Phases.flatMap((phase) => phase.tasks);
assert.equal(tasks.length, entries.length);
for (const task of tasks) {
  const entry = entries.find((entry) => entry[2] === task.id);
  assert(entry, task.id);
  assert.equal(task.done, entry[1] === 'x', task.id);
  assert(checklist.includes(`${task.id} ${task.label}`), task.id);
}
assert.equal(
  round07Phases
    .filter((phase) => phase.kind === 'delivery')
    .flatMap((phase) => phase.tasks).length,
  25,
);
assert.equal(
  round07Phases.filter((phase) => phase.kind === 'preparation').length,
  1,
);
for (const document of round07Documents)
  assert(read(document.file).length > 100);
for (const phase of [41, 42, 43, 44, 45, 46]) {
  const count = phase === 41 ? 3 : 5;
  for (let index = 1; index <= count; index++)
    assert(entries.some((entry) => entry[2] === `P${phase}-0${index}`));
}
const spec = read('docs/rounds/ROUND-07-CHARACTER-AUTHORING.md');
for (const path of round07Documents.map((document) => document.file)) {
  assert(read(path).includes('人物建模验收已取消，不等于通过'), path);
}
assert.equal(
  tasks.filter((task) => task.done && !task.id?.startsWith('P41')).length,
  25,
);
assert(
  tasks
    .find((task) => task.id === 'P45-03')!
    .label.includes('道具建模或授权模型编辑'),
);
for (const capability of [
  '连续网格',
  'UV',
  'Toon',
  '内置 Copilot',
  '原生 Player',
  '精确回滚',
])
  assert(spec.includes(capability), capability);
const visual = read('docs/testing/ROUND-07-VISUAL-ACCEPTANCE.md');
assert(visual.includes('最终每项至少 3'));
assert(visual.includes('用户最终确认必需'));
assert(visual.includes('NOT_RUN'));
const board = read('docs/testing/ROUND-07-HUMAN-BOARD.md');
assert(board.includes('线上发布未完成'));
assert(board.includes('30/40'));
const page = read('app/page.tsx');
assert(page.includes('ownerAccepted: true'));
assert(page.includes('独立环境为用户报告'));
const acceptance = read('docs/testing/ROUND-07-OWNER-ACCEPTANCE.md');
assert(acceptance.includes('我在其他主机看过了，可以确认验收'));
assert(acceptance.includes('USER_REPORTED'));
assert(acceptance.includes('Preview exited without a valid result'));
assert(round07Phases.every((phase) => phase.status === 'completed'));
assert(page.includes('人物建模验收已取消，不等于通过'));
assert(!page.includes('完成高完成度静态角色制作'));
assert(spec.includes('refine-static-assets'));
assert.match(page, /currentRound:\s*['"]ROUND 07['"]/);
for (const token of [
  '...round07Phases',
  'round07Documents.map',
  'DeliveryPanel',
  'aria-pressed={track === value}',
])
  assert(page.includes(token), token);
for (const doc of round07Documents)
  assert.equal(read(`public/round07/${doc.file}`), read(doc.file), doc.file);
console.log(
  JSON.stringify({
    gate: 'R7 preparation documents',
    result: 'passed',
    preparation: 3,
    delivery: 25,
    websiteIntegration: 'SOURCE_CHECKED',
    deployment: 'UNAVAILABLE_EXISTING_SITE',
    productVerification: 'NOT_RUN',
  }),
);
