import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { digest, readJson } from './r10/architecture-inventory.ts';
import { reconcileTests } from './r10/architecture-test-reconciliation.ts';
import { validateTestMapping, type CaseMapping } from './r10/architecture-test-map.ts';
import { rustInputs, verifiedRustRegression } from './r10/architecture-rust-regression.ts';
import { runArchitectureGate } from './r10/evidence.ts';

const instructions = ['AGENTS.md', 'docs/ENGINE-FRAMEWORK-WORKFLOW.md', ...['engine-core', 'engine-world', 'engine-script-quickjs', 'engine-runtime'].map(path => `crates/${path}/AGENTS.md`), ...['contracts', 'compiler', 'runtime-host', 'presentation', 'engine-math', 'resource-validation'].map(path => `studio/${path}/AGENTS.md`)];
runArchitectureGate('P68-02', [
  { id: 'P68-02-C1', run() {
    const actual = reconcileTests();
    const recorded = readJson('docs/design/R10-TEST-RECONCILIATION.json');
    assert.deepEqual(recorded.mapping, actual.mapping);
    assert.deepEqual(recorded.additional, actual.additional);
    assert.equal(actual.baselineCount, 14274);
    const identities = [...actual.mapping.map((entry: CaseMapping) => ({ id: entry.currentId!, path: entry.currentPath, declaredIgnored: entry.declaredIgnored })), ...actual.additional];
    validateTestMapping(identities, actual.mapping, actual.additional);
    assert.throws(() => validateTestMapping(identities, actual.mapping.slice(1), actual.additional), /Missing test identity mapping/u);
    const pkg = readJson('package.json');
    for (const task of readJson('docs/design/R10-ARCHITECTURE-PLAN.json').tasks) assert(existsSync(task.runner.command.replace('node ', '')), task.id);
    assert.throws(() => assert(existsSync('scripts/missing-framework-command.ts'), 'Dangling command'), /Dangling command/u);
    assert(pkg.scripts['check:r10:architecture:workflow']);
    return { originalMapped: actual.mapped, additionalStructuralAnchors: actual.additional.length, staticExecution: 'NOT_RUN', missingMappingAndCommandRejected: true };
  } },
  { id: 'P68-02-C2', run() {
    const pkg = readJson('package.json');
    let commands = 0, resources = 0;
    for (const file of instructions) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/npm run ([\w:.-]+)/gu)) { assert(pkg.scripts[match[1]!], `${file}: ${match[1]}`); commands++; }
      for (const match of source.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/gu)) {
        assert(existsSync(resolve(dirname(file), match[1]!)), `${file}: ${match[1]}`); resources++;
      }
    }
    const build = pkg.scripts['build:game-runtime'];
    assert(build.includes('-p ai-game-runtime'));
    assert(!build.includes('ai-game-script-host'));
    const electron = readFileSync('scripts/build-electron.mjs', 'utf8');
    assert(electron.includes('studio/workspace/runtime-session-worker.ts'));
    assert(!electron.includes('studio/runtime/'));
    const ledger = readJson('docs/design/R10-SOURCE-RELOCATIONS.json');
    const fixtures = ledger.moves.filter((item: { current: string }) => item.current.startsWith('fixtures/engine/runtime/'));
    assert.equal(fixtures.length, 4);
    for (const fixture of fixtures) assert.equal(digest(readFileSync(fixture.current)), fixture.beforeSha256);
    return { instructionFiles: instructions.length, commands, resources, unchangedEngineFixtures: fixtures.length, scope: 'Repository instructions only; project-template installed references are checked by sole SDK regression.' };
  } },
  { id: 'P68-02-C3', run() {
    const rust = verifiedRustRegression();
    const preserved = readJson('docs/design/R10-RUST-ASSERTION-PRESERVATION.json');
    assert.equal(preserved.status, 'PASS'); assert.equal(preserved.tests, 677); assert.equal(preserved.assertions, 4234);
    for (const [file, sha] of Object.entries(preserved.sourceHashes)) assert.equal(digest(readFileSync(file)), sha, file);
    const baseline = readJson('artifacts/r10-architecture/baseline-2026-09-30/test-mapping.json');
    const originalIgnored = baseline.mapping.filter((item: { sourceKind: string; declaredIgnored: boolean }) => item.sourceKind === 'rust-test-declaration' && item.declaredIgnored);
    assert.equal(rust.ignored.length, originalIgnored.length);
    const successes = rust.runs.flatMap((run: { cases: Array<{ status: string }> }) => run.cases).filter((item: { status: string }) => item.status === 'ok').length;
    assert.equal(successes, 575);
    const plan = readJson('docs/design/R10-ARCHITECTURE-PLAN.json');
    const affected = plan.tasks.filter((task: { phase: string }) => ['P65', 'P66', 'P67'].includes(task.phase));
    for (const task of affected) {
      assert.equal(task.status, 'PASSED', task.id);
      const evidence = readJson(task.evidence[0]);
      assert.equal(evidence.status, 'PASS', task.id);
      assert.equal(evidence.cases.length, task.cases.length, task.id);
      assert(evidence.cases.every((item: { status: string }) => item.status === 'PASS'));
      assert.equal(evidence.skips.length, 0);
    }
    const deferred = readJson('docs/testing/R10-ARCHITECTURE-DEFERRED.json');
    assert(deferred.knownFailureObservations.some((item: { id: string; status: string }) => item.id === 'F03' && item.status === 'DEFERRED_PREEXISTING_ASSERTION_MISMATCH'));
    return { rustCasesPassed: successes, rustCasesIgnoredNotAccepted: rust.ignored, unchangedRustAssertions: preserved.assertions, sourceIdentitiesNotExecuted: 'NOT_RUN', affectedTasksWithExplicitResults: affected.length, preexistingFailure: 'F03 retained, not PASS' };
  } },
], [...rustInputs(), ...instructions, 'package.json', 'scripts/build-electron.mjs', 'docs/design/R10-TEST-RECONCILIATION.json', 'docs/design/R10-RUST-ASSERTION-PRESERVATION.json', 'docs/design/R10-ARCHITECTURE-PLAN.json', 'scripts/check-r10-architecture-workflow.ts', 'scripts/r10/architecture-test-reconciliation.ts', 'scripts/r10/architecture-test-map.ts'], { originalIdentityAndAssertionPreservation: true, qualification: 'NOT_EVALUATED' });
