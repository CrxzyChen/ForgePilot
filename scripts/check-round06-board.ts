import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { phases, roadmapMeta, roundHistory, roundDeliverables } from '../lib/historical-roadmap.ts';
import { summarizeRoadmap } from '../lib/roadmap-status.ts';
import { round06Documents } from '../lib/round06.ts';

const root = resolve(import.meta.dirname, '..');
const state = summarizeRoadmap(phases, 'R6');
assert.equal(roadmapMeta.activeTrack, 'R6');
assert.equal(roadmapMeta.currentRound, 'ROUND 06');
assert.equal(roadmapMeta.ownerAccepted, true);
assert.equal(roadmapMeta.closureStatus, 'owner-accepted-closed');
assert.match(roadmapMeta.acceptanceSummary, /已.*闭合/);
assert.equal(state.roundDone, 30);
assert.equal(state.roundProgress, 75);
assert.equal(
  phases
    .find((phase) => phase.code === 'P38')
    ?.tasks.filter((task) => task.done)
    .map((task) => task.id)
    .join(','),
  'P38-01,P38-02,P38-03,P38-04,P38-05,P38-06,P38-07,P38-08,P38-09,P38-10',
);
assert.equal(state.currentPhase?.code, 'P39');
assert.equal(state.roundTotal, 40);
assert.equal(state.preparationTotal, 5);
assert.ok(
  roundDeliverables.some(
    (item) =>
      item.label === 'Copilot 模型控制' && item.value.includes('OpenAI'),
  ),
);
assert.equal(state.currentPhase?.track, 'R6');
assert.equal(roundHistory.R5.ownerAccepted, true);
assert.match(roundHistory.R5.acceptanceSummary, /P33.*延期/);
const fixture = phases.map((p) =>
  p.code === 'P34'
    ? {
        ...p,
        status: 'completed' as const,
        tasks: p.tasks.map((t) => ({ ...t, done: true })),
      }
    : p.track === 'R6'
      ? {
          ...p,
          status: 'planned' as const,
          tasks: p.tasks.map((t) => ({ ...t, done: false })),
        }
      : p,
);
const ready = summarizeRoadmap(fixture, 'R6');
assert.equal(
  ready.currentPhase?.code,
  'P35',
  'Old R5 active stages must not take focus',
);
assert.equal(ready.preparationDone, 5);
assert.equal(ready.roundDone, 0, 'Planning is not implementation');
assert.equal(ready.roundProgress, 0);
const blocked = summarizeRoadmap(
  fixture.map((p) =>
    p.code === 'P35' ? { ...p, status: 'blocked' as const } : p,
  ),
  'R6',
);
assert.equal(blocked.blocked, 1);
assert.equal(blocked.currentPhase?.code, 'P35');
for (const doc of round06Documents) {
  assert.deepEqual(
    readFileSync(join(root, 'public/round06', doc.file)),
    readFileSync(join(root, doc.file)),
    'Published documentation drift: ' + doc.file,
  );
}
const page = readFileSync(join(root, 'app/page.tsx'), 'utf8');
for (const token of [
  'summarizeRoadmap',
  ': round06Documents).map',
  'round06Journeys.map',
  'round06ImportFormats.map',
  'R6 外部模型格式支持计划',
  '独立观察尚未执行',
  'aria-pressed={track === value}',
  'visiblePhases.length === 0',
  '${track} 产品交付进度',
  'roundHistory.R5.acceptanceSummary',
])
  assert.ok(
    page.replace(/\s+/g, '').includes(token.replace(/\s+/g, '')),
    token,
  );
assert.doesNotMatch(page, /P28–P33|Round 05 从完整游戏|P0–P33/);
console.log(
  'R6 board passed: preparation excluded, historical closure retained, filters scoped, downloads exact, independent results NOT_RUN.',
);
