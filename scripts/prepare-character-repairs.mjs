import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
const root = resolve('output/imagegen/white-dress-workflow-v4');
const plan = JSON.parse(readFileSync(join(root, 'repairs.json'), 'utf8'));
assert.equal(new Set(plan.jobs.map((j) => j.id)).size, plan.jobs.length);
for (const job of plan.jobs) {
  for (const input of job.inputs) readFileSync(resolve(input));
  writeFileSync(
    join(root, `${job.id}.txt`),
    `Use case: precise-object-edit. High-quality THREE-DIMENSIONAL DIGITAL GAME MESH reference, not flat drawing or manufactured toy.\n${job.instruction}\nRegion owned: ${job.owns}. Excluded: ${job.excludes}. Semantic parent: ${job.parent}.\nOff-white background, soft neutral directional studio lighting. Preserve invariants of the edit target except the explicitly requested exclusions. Do not add visual complexity. No numeric labels or fake topology. Every main view isolated and uncropped. Use concise view headings only.\n`,
  );
}
console.log(
  `Prepared ${plan.jobs.length} scoped repair requests before generation.`,
);
