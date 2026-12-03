import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const hash = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const ref = p => ({ path: resolve(p), sha256: hash(p) });
const write = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2) + '\n');

export function validateContract(original, current, profile, requiredPaths) {
  const semantic = value => Object.fromEntries(Object.entries(value).filter(([k]) => !profile.allowedContractDifferences.includes(k)));
  assert.deepEqual(semantic(current), semantic(original));
  assert.equal(current.identity, profile.currentIdentity);
  assert.equal(current.status, profile.currentStatus);
  assert.deepEqual(Object.keys(current.sourceHashes).sort(), [...new Set(requiredPaths)].sort());
  for (const [p, h] of Object.entries(current.sourceHashes)) assert.equal(hash(p), h, p);
  assert.deepEqual(current.readmission.original, ref(profile.originalContract));
  assert.deepEqual(current.readmission.profile, ref('docs/testing/R17-CONTRACT-CURRENT-ADMISSION-v1.json'));
}

async function main() {
  const profilePath = 'docs/testing/R17-CONTRACT-CURRENT-ADMISSION-v1.json';
  const profile = read(profilePath), original = read(profile.originalContract);
  const previous = read(profile.preservedFailure);
  assert.deepEqual(previous.cases.map(c => [c.id, c.status]), profile.cases.map((id, i) => [id, i === 3 ? 'FAIL' : 'PASS']));
  assert.equal(previous.failures.length, 1);
  assert.equal(previous.skips.length, 0);
  const hook = 'scripts/engine/r17-contract-current-hook.mjs';
  const graph = await build({ entryPoints: [profile.originalActor], bundle: true, platform: 'node', format: 'esm',
    packages: 'external', write: false, metafile: true, logLevel: 'silent' });
  const paths = [...new Set([...Object.keys(original.sourceHashes), ...Object.keys(graph.metafile.inputs),
    ...readdirSync('templates', { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => resolve(e.parentPath, e.name)),
    profile.originalContract, profile.originalActor, profilePath, hook, process.argv[1],
    'scripts/engine/evidence.ts', 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json',
    'package-lock.json', 'node_modules/esbuild/package.json'])].sort();
  const base = resolve('artifacts/engine-functional/r17-original-case-closure'); mkdirSync(base, { recursive: true });
  const out = mkdtempSync(join(base, 'contract-current-'));
  const current = { ...original, identity: profile.currentIdentity, status: profile.currentStatus,
    sourceHashes: Object.fromEntries(paths.map(p => [p, hash(p)])),
    readmission: { original: ref(profile.originalContract), profile: ref(profilePath), preservedFailure: ref(profile.preservedFailure) } };
  validateContract(original, current, profile, paths);
  const negatives = [];
  for (const [name, mutate] of [
    ['budget-relaxed', c => c.budget.warmSemanticOperationP95Ms++],
    ['case-dropped', c => c.caseParameters.pop()],
    ['dependency-removed', c => c.formalRoundDependency.pop()],
    ['fixture-reduced', c => c.fixture.changesPerPreset--],
    ['failure-recovery-weakened', c => c.failuresAndRecovery.externalIoRollback = 'SUPPORTED'],
    ['source-omitted', c => delete c.sourceHashes[paths[0]]],
    ['source-hash-forged', c => c.sourceHashes[paths[0]] = '0'.repeat(64)],
    ['wrong-original', c => c.readmission.original.sha256 = '0'.repeat(64)],
  ]) {
    const candidate = structuredClone(current); mutate(candidate);
    assert.throws(() => validateContract(original, candidate, profile, paths), name);
    negatives.push({ id: name, status: 'PASS', expectedRejection: true });
  }
  const contractPath = join(out, 'contract.json'); write(contractPath, current);
  const request = { actor: ref(profile.originalActor), contract: ref(contractPath), profile: ref(profilePath) };
  const requestPath = join(out, 'request.json'); write(requestPath, request);
  const taskFolder = resolve('artifacts/engine-functional/R17/P87-01');
  const before = new Set(readdirSync(taskFolder));
  const command = [process.execPath, '--import', pathToFileURL(resolve(hook)).href, resolve(profile.originalActor)];
  write(join(out, 'started.json'), { command, request: ref(requestPath), node: ref(process.execPath), graphInputs: Object.keys(graph.metafile.inputs), qualification: 'NOT_RUN', formalAdmission: false });
  const run = spawnSync(command[0], command.slice(1), { windowsHide: true, encoding: 'utf8',
    env: { ...process.env, R17_CURRENT_CONTRACT_REQUEST: requestPath } });
  writeFileSync(join(out, 'stdout.txt'), run.stdout ?? ''); writeFileSync(join(out, 'stderr.txt'), run.stderr ?? '');
  const outputs = readdirSync(taskFolder).filter(n => !before.has(n));
  const result = { status: 'EXECUTION_REQUIRES_REVIEW', command, exitCode: run.status, signal: run.signal,
    error: run.error ? String(run.error) : null, request, outputs, negativeControls: negatives, qualification: 'NOT_RUN', formalAdmission: false };
  write(join(out, 'execution.json'), result);
  assert.equal(run.status, 0); assert.equal(run.signal, null); assert.equal(outputs.length, 1);
  const rawPath = join(taskFolder, outputs[0], 'result.json'), raw = read(rawPath);
  assert.deepEqual(raw.cases.map(c => [c.id, c.status]), profile.cases.map(id => [id, 'PASS']));
  assert.deepEqual(raw.failures, []); assert.deepEqual(raw.skips, []); assert.deepEqual(raw.changedInputs, []);
  validateContract(original, read(contractPath), profile, paths);
  for (const [p, h] of Object.entries({ ...raw.hashes, ...raw.artifactHashes })) assert.equal(hash(p), h, p);
  const observations = Object.keys(raw.artifactHashes).filter(p => p.endsWith('observations.json')); assert.equal(observations.length, 1);
  const projects = read(observations[0]); assert.deepEqual(projects.map(p => p.family), ['2d', '3d', 'mixed']);
  assert(projects.every(p => p.sourceRestored && p.negativeSelections === 3 && p.installedKnowledge.length > 0));
  assert.equal(raw.cases[2].details.actualNegativeSelections, 10);
  assert.equal(raw.cases[3].details.caseIdentitiesPreserved, 24);
  Object.assign(result, { status: 'CURRENT_CONTRACT_AND_TEMPLATE_SCOPE_VERIFIED', raw: ref(rawPath),
    originalActorUnchanged: ref(profile.originalActor), hook: ref(hook), profile: ref(profilePath),
    originalContractUnchanged: ref(profile.originalContract), preservedFailure: ref(profile.preservedFailure),
    contract: ref(contractPath), cases: raw.cases, currentSourceBindings: paths.length,
    limits: profile.limits });
  write(join(out, 'record.json'), result);
  console.log(JSON.stringify({ record: ref(join(out, 'record.json')), status: result.status, cases: 4,
    negativeControls: negatives.length, sourceBindings: paths.length, qualification: 'NOT_RUN', formalAdmission: false }));
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
