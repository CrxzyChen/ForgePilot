import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { round09Documents, round09Phases } from '../lib/round09.ts';
import { summarizeRoadmap } from '../lib/roadmap-status.ts';

const read = (path: string) => readFileSync(path, 'utf8');
const entries = [
  ...read('docs/rounds/ROUND-09-CHECKLIST.md').matchAll(
    /^- \[([ x])\] (P\d+-\d+) (.+)$/gm,
  ),
];
const tasks = round09Phases.flatMap((phase) => phase.tasks);
assert.equal(tasks.length, 30);
assert.equal(entries.length, 30);
assert.equal(new Set(entries.map((entry) => entry[2])).size, 30);
assert.equal(new Set(tasks.map((task) => task.id)).size, 30);
for (const task of tasks) {
  const entry = entries.find((item) => item[2] === task.id);
  assert(entry, task.id);
  assert.equal(entry[3].trim(), task.label);
  assert.equal(entry[1] === 'x', task.done);
}
for (const phase of round09Phases) {
  assert.equal(phase.tasks.length, 5);
  assert.equal(
    phase.status === 'completed',
    phase.tasks.every((task) => task.done),
  );
  assert(read(round09Documents[0].file).includes(`| ${phase.code} `));
}
for (const doc of round09Documents)
  assert.equal(read(doc.file), read(`public/round09/${doc.file}`));
// Historical R9 acceptance is independent of the current iteration.
const summary = summarizeRoadmap(round09Phases, 'R9');
assert.equal(summary.roundTotal, 30);
assert.equal(summary.roundDone, tasks.filter((task) => task.done).length);
console.log(
  `PASS R9: 30 fixed unique items, matching checklist and downloads; ${summary.roundDone}/30 accepted.`,
);
