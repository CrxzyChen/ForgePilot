import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  round10Documents,
  round10Phases,
  round10Meta,
} from '../lib/round10.ts';
import { nextIteration } from '../lib/historical-roadmap.ts';
import { summarizeRoadmap } from '../lib/roadmap-status.ts';
const hashes: Record<string, string> = {};
function read(path: string) {
  const bytes = readFileSync(path);
  hashes[path] = createHash('sha256').update(bytes).digest('hex');
  return bytes.toString('utf8');
}
const plan = JSON.parse(read('docs/design/R10-ARCHITECTURE-PLAN.json'));
const entries = [
  ...read(plan.checklist).matchAll(/^- \[([ x])\] (P\d+-\d+) (.+)$/gm),
];
const criteria = read(plan.acceptanceCriteria);
const tasks = round10Phases.flatMap((phase) => phase.tasks);
assert.equal(plan.identity, 'r10-architecture/1');
assert.equal(plan.version, 'r10-architecture-plan/1');
assert.equal(plan.fixedTaskCount, 15);
assert.equal(plan.scopePolicy.mode, 'FRAMEWORK_ONLY');
assert.equal(plan.regressionPolicy.scope, 'STRUCTURE_AND_EXISTING_BEHAVIOR');
assert.equal(Object.hasOwn(plan, 'performanceComparison'), false);
const frameworkWorkKinds = [
  'module-ownership',
  'dependency-boundary',
  'migration-plan',
  'sdk-source-relocation',
  'contract-relocation',
  'compiler-module-relocation',
  'host-module-relocation',
  'presentation-module-relocation',
  'control-wiring',
  'world-module-extraction',
  'guest-module-extraction',
  'runtime-composition',
  'architecture-guard',
  'test-and-instruction-organization',
  'framework-acceptance',
];
assert.deepEqual(plan.scopePolicy.allowedWorkKinds, frameworkWorkKinds);
assert(plan.scopePolicy.forbiddenWork.length >= 6);
assert(plan.scopePolicy.missingCapabilities.includes('DEFERRED'));
assert(plan.scopePolicy.internalExtensionPoints.length > 10);
assert(read(plan.specification).includes('FRAMEWORK_ONLY'));
assert(read(plan.architectureDecision).includes('FRAMEWORK_ONLY'));
assert(criteria.includes('STRUCTURE_AND_EXISTING_BEHAVIOR'));
assert(round10Meta.acceptanceSummary.includes('不实现功能'));
for (const list of [tasks, entries, plan.tasks]) assert.equal(list.length, 15);
assert.equal(new Set(tasks.map((task) => task.id)).size, 15);
assert.equal(new Set(entries.map((entry) => entry[2])).size, 15);
assert.equal(
  new Set(plan.tasks.map((task: { id: string }) => task.id)).size,
  15,
);
assert.equal([...criteria.matchAll(/^\| P\d+-\d+\s*\|/gm)].length, 15);
assert.deepEqual(
  round10Phases.map((phase) => phase.code),
  ['P64', 'P65', 'P66', 'P67', 'P68'],
);
assert.deepEqual(
  round10Phases.map((phase) => phase.tasks.length),
  [3, 3, 3, 3, 3],
);
assert.deepEqual(
  plan.phases,
  round10Phases.map((phase) => phase.code),
);
assert.equal(plan.firstWorkItem, 'P64-01');
const caseIds: string[] = [];
for (const phase of round10Phases) {
  assert.equal(phase.track, 'R10');
  assert(read(plan.specification).includes(`| ${phase.code} `));
  if (phase.status === 'completed')
    assert(phase.tasks.every((task) => task.done));
  for (const task of phase.tasks) {
    const entry = entries.find((candidate) => candidate[2] === task.id);
    const item = plan.tasks.find(
      (candidate: { id: string }) => candidate.id === task.id,
    );
    assert(entry && item, task.id);
    assert.equal(entry[3].trim(), task.label);
    assert.equal(item.title, task.label);
    assert.equal(item.phase, phase.code);
    assert.equal(entry[1] === 'x', task.done);
    assert.equal(item.status === 'PASSED', task.done);
    assert.equal(item.workKind, frameworkWorkKinds[tasks.indexOf(task)]);
    assert.equal(item.validationScope, 'STRUCTURE_AND_EXISTING_BEHAVIOR');
    assert.match(criteria, new RegExp(`\\| ${task.id}\\s*\\|`, 'u'));
    for (const field of ['deliverable', 'acceptance'])
      assert(item[field]?.length > 10, `${task.id}: ${field}`);
    assert(item.targetPaths.length > 0 && item.requiredEvidence.length > 0);
    assert(item.cases.length >= 3, `${task.id}: concrete cases required`);
    for (const scenario of item.cases) {
      caseIds.push(scenario.id);
      assert(criteria.includes(scenario.id));
      assert(scenario.assertion.length > 0);
    }
    assert(['NOT_IMPLEMENTED', 'AVAILABLE'].includes(item.runner.availability));
    if (item.runner.availability === 'NOT_IMPLEMENTED') assert(!task.done);
    if (task.done) {
      assert.equal(item.runner.availability, 'AVAILABLE');
      assert(item.evidence.length > 0, `${task.id}: evidence required`);
      for (const evidence of item.evidence) {
        assert(
          existsSync(evidence),
          `${task.id}: missing evidence ${evidence}`,
        );
        if (evidence.endsWith('/result.json')) {
          const report = JSON.parse(read(evidence));
          assert.equal(report.identity, plan.identity);
          assert.equal(report.item, task.id);
          assert.equal(report.status, 'PASS');
          assert.deepEqual(
            report.cases.map((entry: { id: string }) => entry.id).sort(),
            item.cases.map((entry: { id: string }) => entry.id).sort(),
          );
          assert(
            report.cases.every(
              (entry: { status: string }) => entry.status === 'PASS',
            ),
          );
          assert.equal(report.failures.length, 0);
          assert.equal(report.skips.length, 0);
        }
      }
    }
  }
}
assert.equal(new Set(caseIds).size, caseIds.length);
function assertAcyclic(items: Array<{ id: string; dependsOn: string[] }>) {
  const index = new Map(items.map((item) => [item.id, item]));
  assert.equal(index.size, items.length);
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(id: string) {
    assert(!visiting.has(id), `cyclic dependency: ${id}`);
    if (visited.has(id)) return;
    const item = index.get(id);
    assert(item, `missing dependency: ${id}`);
    visiting.add(id);
    for (const dependency of item.dependsOn) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  }
  for (const item of items) visit(item.id);
}
assertAcyclic(plan.tasks);
assertAcyclic(
  plan.ownership.map((domain: { id: string; mayDependOn: string[] }) => ({
    id: domain.id,
    dependsOn: domain.mayDependOn,
  })),
);
for (const retired of plan.retiredPlanningPaths)
  assert(!existsSync(retired), `Retired round planning returned: ${retired}`);
for (const path of ['lib/round10.ts', 'lib/roadmap.ts', 'app/page.tsx'])
  assert(
    !/P(?:59|60|61|62|63)(?:\b|–)|高效运行时与 AI 全流程开发|1\/15/u.test(
      read(path),
    ),
    `Superseded board data in ${path}`,
  );
assert.equal(round10Documents.length, 9);
const expectedDownloads = new Set<string>();
for (const document of round10Documents) {
  assert.equal(
    read(document.file),
    read(`public/round10/${document.file}`),
    document.file,
  );
  expectedDownloads.add(document.file);
}
const actualDownloads = readdirSync('public/round10', {
  recursive: true,
  withFileTypes: true,
})
  .filter((entry) => entry.isFile())
  .map((entry) =>
    relative(
      resolve('public/round10'),
      join(entry.parentPath, entry.name),
    ).replaceAll('\\', '/'),
  );
assert.deepEqual(actualDownloads.sort(), [...expectedDownloads].sort());
// R10 keeps its own accepted identity after the owner establishes a later round.
// Preserve the original planned-R10 assertions under their original board state.
// This historical branch is not current executed functional coverage.
if (nextIteration.code === 'R10' && plan.implementationStatus === 'NOT_STARTED') {
  assert.equal(nextIteration.identity, plan.identity);
  assert.equal(nextIteration.specification, plan.specification);
  assert.equal(nextIteration.code, 'R10');
  assert.equal(nextIteration.status, 'planned');
}
assert.equal(nextIteration.code, 'R11');
assert(['planned', 'active', 'completed'].includes(nextIteration.status));
assert.equal(nextIteration.identity, 'r11-runtime-foundation/1');
assert.equal(
  nextIteration.specification,
  'docs/rounds/ROUND-11-RUNTIME-FOUNDATION.md',
);
assert.equal(round10Meta.activeTrack, 'R10');
assert.equal(plan.round, 'R10');
const summary = summarizeRoadmap(round10Phases, 'R10');
assert.equal(summary.roundTotal, 15);
assert.equal(summary.roundDone, plan.accepted);
if (plan.implementationStatus === 'NOT_STARTED') {
  assert.equal(summary.roundDone, 0);
  assert(round10Phases.every((phase) => phase.status === 'planned'));
  assert(
    plan.tasks.every((task: { status: string }) => task.status === 'PLANNED'),
  );
  assert(['planned', 'active', 'completed'].includes(nextIteration.status));
}
for (const [file, hash] of Object.entries(hashes))
  assert.equal(
    createHash('sha256').update(readFileSync(file)).digest('hex'),
    hash,
    file,
  );
mkdirSync(resolve('artifacts/round10-architecture-planning'), {
  recursive: true,
});
const output = mkdtempSync(
  join(resolve('artifacts/round10-architecture-planning'), 'run-'),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      version: 'r10-architecture-planning-result/1',
      status: 'PASS',
      scope: 'PLANNING_AND_BOARD_ONLY',
      scopeMode: plan.scopePolicy.mode,
      implementation: plan.implementationStatus,
      qualification: 'NOT_EVALUATED',
      identity: plan.identity,
      tasks: tasks.length,
      specifiedCases: caseIds.length,
      accepted: summary.roundDone,
      documents: expectedDownloads.size,
      hashes,
    },
    null,
    2,
  ),
);
console.log(
  `PASS FRAMEWORK_ONLY R10 planning: 5 phases, 15 tasks, ${caseIds.length} specified cases, 9 current documents, acyclic dependencies, retired planning absent; ${summary.roundDone}/15 accepted. ${output}`,
);
