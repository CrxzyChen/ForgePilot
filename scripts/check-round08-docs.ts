import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { round08Phases, round08Documents } from '../lib/round08.ts';
import { summarizeRoadmap } from '../lib/roadmap-status.ts';

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const checklist = read('docs/rounds/ROUND-08-CHECKLIST.md');
const entries = [...checklist.matchAll(/^- \[([ x])\] (P\d+-\d+) (.+)$/gm)];
const tasks = round08Phases.flatMap((p) => p.tasks);
assert.equal(entries.length, 30);
assert.equal(tasks.length, entries.length);
assert.equal(new Set(tasks.map((t) => t.id)).size, tasks.length);
for (const task of tasks) {
  const entry = entries.find((e) => e[2] === task.id);
  assert(entry, task.id);
  assert.equal(entry[3].trim(), task.label);
  assert.equal(entry[1] === 'x', task.done);
}
const summary = summarizeRoadmap(round08Phases, 'R8');
assert.equal(
  read('docs/testing/P48-ACCEPTANCE-AUDIT.md'),
  read('public/round08/docs/testing/P48-ACCEPTANCE-AUDIT.md'),
);
assert.equal(summary.roundDone, 30);
assert.equal(summary.roundTotal, 30);
assert.equal(summary.roundProgress, 100);
assert.equal(summary.currentPhase?.code, 'P52');
assert.equal(summary.nextTask, undefined);

assert(round08Phases.every((phase) => phase.status === 'completed'));
assert(read('docs/testing/R8-OWNER-ACCEPTANCE.md').includes('**ACCEPTED**'));
for (const document of round08Documents) {
  assert.equal(read(document.file), read(`public/round08/${document.file}`));
}
const spec = read(round08Documents[0].file);
for (const phase of round08Phases) assert(spec.includes(`| ${phase.code} `));
const page = read('app/page.tsx');
assert(page.includes("'R6'>('R9')"));
assert(page.includes('round08Documents.map'));
assert(page.includes('...round08Phases'));
assert(page.includes('功能待实现 · 未验收'));
assert(page.includes("track === 'R6'"));
console.log(
  'PASS R8: 30 unique items, 30 accepted items, P47–P52 completed, 100% acceptance including explicit owner decision, matching document downloads and board wiring.',
);
