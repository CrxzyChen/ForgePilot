import assert from 'node:assert/strict';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import {
  enginePlan,
  milestones,
  tasks,
  engineDocuments,
  completedTasks,
  engineStatusText,
  type EngineTask,
} from '../lib/engine-product.ts';
import { renderEngineChecklist } from './engine-product-docs.ts';

type Plan = typeof enginePlan;
type EvidenceIndex = {
  version: 'engine-plan-evidence-index/1';
  files: Record<string, { bytes: number; sha256: string }>;
  directories: string[];
};
const indexPath = 'docs/history/plan-evidence-index.json';
const mode = process.argv.slice(2);
assert(
  mode.length === 0 ||
    (mode.length === 1 &&
      ['--source-only', '--record-evidence-index'].includes(mode[0]!)),
  'Unknown planning check option',
);
const sourceOnly = mode[0] === '--source-only';
const recordIndex = mode[0] === '--record-evidence-index';
const index: EvidenceIndex | undefined = sourceOnly
  ? JSON.parse(readFileSync(indexPath, 'utf8'))
  : undefined;
if (sourceOnly) {
  assert(index);
  assert.equal(index.version, 'engine-plan-evidence-index/1');
  assert(Array.isArray(index.directories));
  for (const [path, record] of Object.entries(index.files)) {
    assert(Number.isSafeInteger(record.bytes) && record.bytes >= 0, path);
    assert.match(record.sha256, /^[0-9a-f]{64}$/u, path);
  }
}
const historicalPaths = new Set<string>();

// Historical plans contain both Windows and POSIX separators. The published
// index identifies existing archives without distributing their private bytes.
function checkReference(path: string) {
  const local = path.replaceAll('\\', '/');
  const name = relative('.', resolve(local)).replaceAll('\\', '/');
  if (name.startsWith('artifacts/')) {
    if (index) {
      assert(
        Object.hasOwn(index.files, name) || index.directories.includes(name),
        `Unknown historical evidence reference: ${name}`,
      );
      historicalPaths.add(name);
      return;
    }
    assert(existsSync(local), `Missing historical evidence: ${name}`);
    if (recordIndex) historicalPaths.add(name);
  } else {
    assert(existsSync(local), path);
  }
}
function validate(plan: Plan) {
  assert.equal(plan.identity, 'engine-product-development/1');
  const ids = new Set<string>();
  const all = plan.milestones.flatMap((m) => m.tasks);
  const byTask = new Map(all.map((task) => [task.id, task]));
  const ms = new Map(plan.milestones.map((m) => [m.id, m]));
  const seen = new Set<string>(),
    visiting = new Set<string>();
  function visit(id: string) {
    assert(ms.has(id), `Unknown dependency ${id}`);
    assert(!visiting.has(id), `Dependency cycle ${id}`);
    if (seen.has(id)) return;
    visiting.add(id);
    ms.get(id)!.dependsOn.forEach(visit);
    visiting.delete(id);
    seen.add(id);
  }
  plan.milestones.forEach((m) => visit(m.id));
  const visitedTasks = new Set<string>(),
    visitingTasks = new Set<string>();
  function visitTask(id: string) {
    assert(byTask.has(id), `Unknown task dependency ${id}`);
    assert(!visitingTasks.has(id), `Task dependency cycle ${id}`);
    if (visitedTasks.has(id)) return;
    visitingTasks.add(id);
    byTask.get(id)!.dependsOn.forEach(visitTask);
    visitingTasks.delete(id);
    visitedTasks.add(id);
  }
  all.forEach((task) => visitTask(task.id));
  for (const m of plan.milestones) {
    assert(!ids.has(m.id));
    ids.add(m.id);
    for (const task of m.tasks) {
      assert(!ids.has(task.id));
      ids.add(task.id);
      assert(
        [
          'NOT_STARTED',
          'IMPLEMENTING',
          'VERIFYING',
          'BLOCKED',
          'DONE',
        ].includes(task.status),
      );
      assert(task.deliverables.length > 0 && task.acceptance.length > 0);
      task.entryPoints.forEach((p) => assert(existsSync(p), p));
      for (const item of task.acceptance) {
        assert(!ids.has(item.id));
        ids.add(item.id);
        assert(['NOT_RUN', 'PASS', 'FAIL', 'BLOCKED'].includes(item.status));
        if (item.status === 'PASS')
          assert(item.evidence.length > 0, `PASS needs evidence ${item.id}`);
        item.evidence.forEach(checkReference);
      }
      if (task.status === 'DONE') {
        assert(task.evidence.length > 0, `DONE needs evidence ${task.id}`);
        assert(
          task.acceptance.every((a) => a.status === 'PASS'),
          `Incomplete acceptance ${task.id}`,
        );
      }
      task.evidence.forEach(checkReference);
    }
  }
  assert(all.some((t) => t.id === plan.firstTask));
  assert(existsSync(plan.architectureRevision.decision));
  assert(
    plan.architectureRevision.sequence.every((id) =>
      all.some((t) => t.id === id),
    ),
  );
  assert(
    plan.architectureRevision.sequence.includes(
      plan.architectureRevision.currentTask,
    ),
  );
  assert(
    all.some(
      (t) =>
        t.id === plan.architectureRevision.currentTask && t.status !== 'DONE',
    ),
  );
  const current = byTask.get(plan.architectureRevision.currentTask)!;
  assert(
    current.dependsOn.every((id) => byTask.get(id)?.status === 'DONE'),
    'Current task prerequisites incomplete',
  );
  assert.equal(
    new Set(plan.architectureRevision.sequence).size,
    plan.architectureRevision.sequence.length,
  );
  for (const id of plan.architectureRevision.sequence) {
    for (const dependency of byTask.get(id)!.dependsOn) {
      assert(
        plan.architectureRevision.sequence.includes(dependency),
        `Unscheduled prerequisite ${dependency}`,
      );
      assert(
        plan.architectureRevision.sequence.indexOf(dependency) <
          plan.architectureRevision.sequence.indexOf(id),
        `Reversed prerequisite ${id}`,
      );
    }
  }
  const rebuild = plan.reconstruction;
  assert(existsSync(rebuild.archiveManifest));
  assert(existsSync(rebuild.preservedAcceptance));
  assert(rebuild.newTasks.every((id) => byTask.has(id)));
  assert.equal(rebuild.executionModelTask, 'N10-08');
  assert(
    byTask.get(rebuild.executionModelTask)!.dependsOn.includes('N10-07'),
    'Execution model must follow ordinary integration',
  );
  const preserved = JSON.parse(
    readFileSync(rebuild.preservedAcceptance, 'utf8'),
  );
  for (const original of preserved.tasks) {
    const task = byTask.get(original.id);
    assert(task, `Missing original task ${original.id}`);
    if (original.status === 'DONE')
      assert.equal(task.status, 'DONE', original.id);
    for (const originalCriterion of original.acceptance) {
      const criterion: EngineTask['acceptance'][number] | undefined =
        task.acceptance.find((item) => item.id === originalCriterion.id);
      assert(criterion, `Missing original criterion ${originalCriterion.id}`);
      assert.equal(
        criterion.criterion,
        originalCriterion.criterion,
        `Rewritten original criterion ${criterion.id}`,
      );
      if (originalCriterion.status === 'PASS')
        assert.equal(criterion.status, 'PASS', criterion.id);
      assert(
        originalCriterion.evidence.every((path: string) =>
          criterion.evidence.includes(path),
        ),
        `Removed original evidence ${criterion.id}`,
      );
    }
    assert(
      original.evidence.every((path: string) => task.evidence.includes(path)),
      `Removed original task evidence ${task.id}`,
    );
  }
  for (const constraint of preserved.externalConstraints) {
    const retained = plan.externalConstraints.find(
      (item) => item.id === constraint.id,
    );
    assert(retained, `Removed external constraint ${constraint.id}`);
    assert(
      constraint.tasks.every((id: string) => retained.tasks.includes(id)),
      `Removed constraint scope ${constraint.id}`,
    );
  }
  for (const x of plan.externalConstraints)
    x.tasks.forEach((id) => assert(all.some((t) => t.id === id)));
  const caps = new Set(plan.milestones.flatMap((m) => m.capabilities));
  for (let i = 1; i <= 13; i++)
    assert(caps.has(`B${String(i).padStart(2, '0')}`));
  assert(plan.supersedes.every((p) => !p.resume));
  assert.equal(plan.goalService.automaticResumeAllowed, false);
}
validate(enginePlan);
const archive = JSON.parse(
  readFileSync(enginePlan.reconstruction.archiveManifest, 'utf8'),
);
for (const file of archive.files) {
  checkReference(file.snapshot);
  if (index) {
    assert.deepEqual(
      index.files[file.snapshot],
      { bytes: file.bytes, sha256: file.sha256 },
      file.snapshot,
    );
    continue;
  }
  const bytes = readFileSync(file.snapshot);
  assert.equal(bytes.length, file.bytes, file.snapshot);
  assert.equal(
    createHash('sha256').update(bytes).digest('hex'),
    file.sha256,
    file.snapshot,
  );
}
assert.equal(
  readFileSync(enginePlan.checklist, 'utf8'),
  renderEngineChecklist(),
);
for (const doc of engineDocuments) {
  assert.equal(
    readFileSync(`public/engine-product/${doc.path}`, 'utf8'),
    readFileSync(doc.path, 'utf8'),
    doc.path,
  );
  if (doc.path.endsWith('.md'))
    for (const match of readFileSync(doc.path, 'utf8').matchAll(
      /\]\(([^)#]+)(?:#[^)]*)?\)/gu,
    )) {
      // Published source references are URLs, not workspace paths.
      if (/^https?:\/\//u.test(match[1]!)) continue;
      checkReference(resolve(dirname(doc.path), match[1]!));
    }
}
if (index) {
  assert.deepEqual(
    [...historicalPaths].sort(),
    [...Object.keys(index.files), ...index.directories].sort(),
    'Historical evidence index contains unused references',
  );
}
assert(!/33\/48|R16.*施工|Goal 已启动/u.test(engineStatusText()));
for (const path of [
  'public/engine-functional',
  'public/round06',
  'public/round07',
  'public/round08',
  'public/round09',
  'public/round10',
])
  assert(!existsSync(path), path);
for (const path of [
  'AGENTS.md',
  'README.md',
  'docs/ENGINE-FRAMEWORK-WORKFLOW.md',
])
  assert(readFileSync(path, 'utf8').includes('ENGINE-PLAN.json'));
const bundle = await build({
  entryPoints: ['app/page.tsx'],
  bundle: true,
  write: false,
  metafile: true,
  packages: 'external',
  platform: 'browser',
  jsx: 'automatic',
});
for (const p of Object.keys(bundle.metafile!.inputs))
  assert(
    !/historical-roadmap|engine-development\.ts|lib\/round\d|ENGINE-FUNCTIONAL-PLAN/u.test(
      p,
    ),
    `Historical runtime import ${p}`,
  );
const rejected: string[] = [];
for (const [name, change] of [
  [
    'cycle',
    (p: Plan) => {
      p.milestones[0]!.dependsOn = [p.milestones[0]!.id];
    },
  ],
  [
    'false-completion',
    (p: Plan) => {
      p.milestones[0]!.tasks[0]!.status = 'DONE';
      p.milestones[0]!.tasks[0]!.acceptance[0]!.status = 'NOT_RUN';
      p.milestones[0]!.tasks[0]!.acceptance[0]!.evidence = [];
    },
  ],
  [
    'duplicate-task',
    (p: Plan) => {
      p.milestones[0]!.tasks[1]!.id = p.milestones[0]!.tasks[0]!.id;
    },
  ],
  [
    'unknown-architecture-step',
    (p: Plan) => {
      p.architectureRevision.sequence.push('MISSING');
    },
  ],
  [
    'completed-architecture-current-task',
    (p: Plan) => {
      p.architectureRevision.currentTask = 'N01-01';
      p.architectureRevision.sequence.push('N01-01');
    },
  ],
  [
    'unknown-constraint-task',
    (p: Plan) => {
      p.externalConstraints[0]!.tasks = ['MISSING'];
    },
  ],
  [
    'task-cycle',
    (p: Plan) => {
      const task = p.milestones
        .flatMap((m) => m.tasks)
        .find((t) => t.id === 'N10-02')!;
      task.dependsOn = ['N10-02'];
    },
  ],
  [
    'unknown-task-dependency',
    (p: Plan) => {
      p.milestones[0]!.tasks[0]!.dependsOn = ['MISSING'];
    },
  ],
  [
    'premature-current-task',
    (p: Plan) => {
      const tasks = p.milestones.flatMap((m) => m.tasks);
      // Construct the failure in this cloned fixture, independent of live progress.
      const premature = tasks.find((task) => task.id === 'N10-08')!;
      const prerequisite = tasks.find((task) => task.id === 'N10-07')!;
      assert(premature.dependsOn.includes(prerequisite.id));
      premature.status = 'NOT_STARTED';
      prerequisite.status = 'NOT_STARTED';
      p.architectureRevision.currentTask = premature.id;
    },
  ],
  [
    'early-execution-model',
    (p: Plan) => {
      p.milestones
        .flatMap((m) => m.tasks)
        .find((t) => t.id === 'N10-08')!.dependsOn = [];
    },
  ],
  [
    'rewritten-original-criterion',
    (p: Plan) => {
      p.milestones[0]!.tasks[0]!.acceptance[0]!.criterion =
        'Changed requirement';
    },
  ],
  [
    'removed-original-evidence',
    (p: Plan) => {
      p.milestones[0]!.tasks[0]!.acceptance[0]!.evidence = [
        'docs/development/ENGINE-PLAN.json',
      ];
    },
  ],
] as const) {
  const copy = structuredClone(enginePlan);
  change(copy);
  if (name === 'premature-current-task') {
    assert.throws(
      () => validate(copy),
      /Current task prerequisites incomplete/u,
      name,
    );
  } else {
    assert.throws(() => validate(copy), name);
  }
  rejected.push(name);
}
if (index) {
  const probe = structuredClone(enginePlan);
  probe.milestones[0]!.tasks[0]!.evidence.push(
    'artifacts/unregistered-planning-evidence.json',
  );
  assert.throws(
    () => validate(probe),
    /Unknown historical evidence reference/u,
  );
  rejected.push('unregistered-historical-evidence');
}
if (recordIndex) {
  const recorded: EvidenceIndex = {
    version: 'engine-plan-evidence-index/1',
    files: {},
    directories: [],
  };
  for (const path of [...historicalPaths].sort()) {
    const stat = statSync(path);
    if (stat.isDirectory()) {
      recorded.directories.push(path);
      continue;
    }
    assert(stat.isFile(), path);
    const digest = createHash('sha256');
    for await (const bytes of createReadStream(path)) digest.update(bytes);
    recorded.files[path] = { bytes: stat.size, sha256: digest.digest('hex') };
  }
  writeFileSync(indexPath, JSON.stringify(recorded, null, 2) + '\n');
}
mkdirSync('artifacts/engine-product-board', { recursive: true });
const report = {
  identity: enginePlan.identity,
  status: sourceOnly
    ? 'PASS_SOURCE_PLAN_AND_ISOLATION'
    : 'PASS_PLAN_AND_ISOLATION',
  historicalEvidence: sourceOnly ? 'REFERENCES_ONLY' : 'ORIGINAL_PATHS_PRESENT',
  milestones: milestones.length,
  tasks: tasks.length,
  acceptance: tasks.reduce((n, t) => n + t.acceptance.length, 0),
  accepted: completedTasks,
  documents: engineDocuments.length,
  archivedFiles: archive.files.length,
  currentTask: enginePlan.architectureRevision.currentTask,
  newFrameworkTasks: enginePlan.reconstruction.newTasks.length,
  newFrameworkImplementation: 'NOT_RUN_BY_DOCUMENT_CHECK',
  negativeControls: rejected,
  activeImports: Object.keys(bundle.metafile!.inputs),
  productQualification: 'NOT_RUN',
};
writeFileSync(
  sourceOnly
    ? 'artifacts/engine-product-board/planning-source.json'
    : 'artifacts/engine-product-board/planning.json',
  JSON.stringify(report, null, 2) + '\n',
);
console.log(
  JSON.stringify({ ...report, activeImports: report.activeImports.length }),
);
