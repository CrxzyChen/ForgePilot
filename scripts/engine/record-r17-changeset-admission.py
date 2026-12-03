"""Record scoped admission implementation without promoting formal rounds."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def absolute(p):
    p = Path(p)
    return p if p.is_absolute() else ROOT / p
def read(p): return json.loads(absolute(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with absolute(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def ref(p):
    p = absolute(p)
    return dict(receipt=str(p.relative_to(ROOT)).replace('\\', '/'), receiptSha256=sha(p))
def write(p, d): absolute(p).write_bytes((json.dumps(d, ensure_ascii=False, indent=2) + '\n').encode('utf8'))
def verify(bindings):
    for p, h in bindings.items(): assert sha(p) == h, p
def gate(p, count):
    r = read(p)
    assert r['status'] == 'PASS' and len(r['cases']) == count and not r['failures'] and not r['skips'] and not r.get('changedInputs', [])
    assert all(c['status'] == 'PASS' for c in r['cases'])
    verify({**r['hashes'], **r.get('artifactHashes', {})})
    return {**ref(p), 'status': 'PASS', 'scope': r['scope'], 'cases': r['cases'], 'currentWholeRecordedClosure': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}

prior_path = 'artifacts/engine-functional/r17-authoring-working-cancel-record/record-a75sjc21/record.json'
prior = read(prior_path); assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
status_path = 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assert sha(status_path) == prior['statusDocument']['receiptSha256']; verify(prior['protectedHashes'])
preparation_path = 'artifacts/engine-functional/r17-changeset-admission-preparation/prepared-q7ox1zz7/preparation.json'
preparation = read(preparation_path)
baseline = read(preparation['baseline']['receipt'])
assert sha(preparation['baseline']['receipt']) == preparation['baseline']['receiptSha256']
assert baseline['status'] == 'FAIL' and len(baseline['cases']) == len(baseline['failures']) == 3 and not baseline['skips']
for path, snapshot in baseline['sourceSnapshots'].items():
    assert sha(absolute(preparation['baseline']['receipt']).parent / snapshot) == baseline['hashes'][path], path
verify(baseline['artifactHashes'])
old_observations = read(next(iter(baseline['artifactHashes'])))['observations']
assert sum(o['status'] == 'ACCEPTED' for probe in old_observations for o in probe['outcomes']) == 6

support = {
    'changesetAdmission': gate('artifacts/engine-functional/R17/P88-01-changeset-admission/run-YEiE4Q/result.json', 4),
    'changesetInputCharge': gate('artifacts/engine-functional/R17/P88-01-changeset-input-charge/run-FPOatw/result.json', 3),
    'changesetRegressions': gate('artifacts/engine-functional/R17/P88-01-changeset-regressions/run-b5OLQp/result.json', 3),
    'legacyChangesetRecovery': gate('artifacts/engine-functional/R17/P88-01-legacy-changeset-recovery/run-PC0Kqx/result.json', 1),
    'emptyFileChangesetRecovery': gate('artifacts/engine-functional/R17/P88-01-changeset-empty-files/run-QlIg7q/result.json', 2),
    'authoringQueue': gate('artifacts/engine-functional/R17/P88-01-authoring-queue/run-Dq4N3K/result.json', 2),
    'authoringWorkingCancel': gate('artifacts/engine-functional/R17/P88-01-authoring-working-cancel/run-2X7Om2/result.json', 2),
}
assert [c['id'] for c in baseline['cases']] == [c['id'] for c in support['changesetAdmission']['cases'][:3]]
for c in support['changesetAdmission']['cases'][:3]:
    assert c['details']['sourceWrites'] == c['details']['persistedProposals'] == 0 and c['details']['scratchCleaned']
    assert len(c['details']['outcomes']) == 2 and all(o['status'] == 'REJECTED' for o in c['details']['outcomes'])
boundaries = support['changesetAdmission']['cases'][3]['details']
assert boundaries['exactInputBytes'] == 4194304 and boundaries['exactOperationCount'] == boundaries['exactNetFiles'] == 16
assert support['legacyChangesetRecovery']['cases'][0]['details']['restoredFiles'] == 17
assert support['emptyFileChangesetRecovery']['cases'][1]['details']['inverseByteDifferences'] == 0
type_path = 'artifacts/engine-functional/r17-changeset-admission-verification/run-9fQBRx/result.json'
types = read(type_path); assert types['status'] == 'PASS' and types['diagnostics'] == types['lintExitCode'] == 0 and len(types['roots']) == 9
verify({**types['hashes'], **types['artifactHashes']})
guard_path = 'artifacts/r10-architecture/P68-01/run-YPfWGS/result.json'
support['dependencyGuard'] = gate(guard_path, 4)
support['typeLint'] = {**ref(type_path), 'status': 'PASS', 'scope': 'Four product roots and five scoped assertion scripts, TypeScript and lint', 'roots': types['roots'], 'currentWholeRecordedClosure': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}

base = ROOT / 'artifacts/engine-functional/r17-changeset-admission-record'; base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base)); relative = str(out.relative_to(ROOT)).replace('\\', '/')
shutil.copyfile(ROOT / status_path, out / Path(status_path).name)
old = read(status_path); status = copy.deepcopy(old)
changes = {}
for index, c in enumerate(preparation['changes']):
    assert sha(c['beforeSnapshot']) == c['beforeSha256']
    candidate = out / f'{index}-after.ts'; shutil.copyfile(ROOT / c['path'], candidate)
    changes[c['path']] = dict(beforeSha256=c['beforeSha256'], beforeSnapshot=ref(c['beforeSnapshot']), afterSha256=sha(c['path']), afterSnapshot=ref(candidate))
new_path = preparation['newProductPaths'][0]
candidate = out / '3-after.ts'; shutil.copyfile(ROOT / new_path, candidate)
changes[new_path] = dict(new=True, afterSha256=sha(new_path), afterSnapshot=ref(candidate))
assert len(changes) == 4
historical = {}
for key, item in status['support'].items():
    r = read(item['receipt']); bindings = {**r.get('hashes', {}), **r.get('artifactHashes', {})}
    drift = [p for p, h in bindings.items() if sha(p) != h]
    if drift:
        historical[key] = drift; item['currentWholeRecordedClosure'] = False
        item['applicability'] = 'Preserved at its recorded source epoch; current ChangeSet admission changes the host/worker closure. No whole-source or performance readmission is inferred.'
for p, c in changes.items():
    if p in status['sourceChanges']:
        assert status['sourceChanges'][p]['afterSha256'] == c['beforeSha256']
        status['sourceChanges'][p]['afterSha256'] = c['afterSha256']
    else: status['sourceChanges'][p] = {k: v for k, v in c.items() if k != 'afterSnapshot'}
status['support'].update({'changesetAdmission/' + k: v for k, v in support.items() if k not in ('authoringQueue', 'authoringWorkingCancel')})
status['support'].update({k: support[k] for k in ('authoringQueue', 'authoringWorkingCancel')})
contracts = ['docs/design/R17-CHANGESET-ADMISSION-CONTRACT-v1.json', 'docs/design/R17-LEGACY-CHANGESET-RECOVERY-CONTRACT-v1.json']
status['supplementalContracts'].extend(ref(p) for p in contracts)
status['originalFrozenContractSourceDrift'] = [dict(path=p, frozenSha256=h, currentSha256=sha(p)) for p, h in read('docs/design/R17-AUTHORING-CONTRACT-v1.json')['sourceHashes'].items() if sha(p) != h]
status['currentRawControlMeasurement']['currentWholeRecordedClosure'] = False
status['currentRawControlMeasurement']['applicability'] = 'Original measurement preserved. Current admission changes the source closure; no new 72-journey or P95 measurement in this followup.'
status['verification']['currentWholeRecordedClosure'] = False
status['verification']['applicability'] = 'Preserved initial implementation verification; current scoped checks are in changesetAdmission support.'
followup = dict(identity='r17-changeset-admission-followup/1', priorRecord=ref(prior_path), priorStatusSnapshot=ref(out / Path(status_path).name), preparation=ref(preparation_path), contracts=[ref(p) for p in contracts], baseline=preparation['baseline'], baselineCasesFailed=3, sourceChanges=changes, support=support, historicalWholeClosureDrift=historical, preservedFailures=[ref('artifacts/engine-functional/r17-changeset-admission-verification/run-G5dA6y/result.json')], claim='Reject over 16 operations, 4 MiB JSON input and 16 net changed files on direct/shared proposal paths. Count empty source deletion separately from empty content. Preserve actual old 17-file owned inverse, approval requirements, transaction crash recovery and fresh submission after cancellation.', limits=dict(operations=16, inputBytes=4194304, files=16), currentPerformanceMeasurement='NOT_RUN', completeBudgetEnforcement='NOT_IMPLEMENTED', qualification='NOT_RUN', formalAdmission=False)
status['followups'].append(followup)
status['preservedFailures'].append(preparation['baseline'])
status['implementation'].append('Current direct/shared ChangeSet admission enforces 16 operations, 4 MiB JSON input and 16 net changed files; empty file deletions count by presence. Exact owned inverse remains available for actual old 17-file transactions.')
status['limitations'].extend([
    'This admission slice does not enforce 32 MiB/4096 project source bounds, aggregate 256 KiB diff output, 1 MiB diagnostics, summary/description size or complete control/child RSS budgets.',
    'Ordinary candidate rematerialization, including approval, rejects more than 16 net file changes. An old unapproved oversized ordinary proposal may require replanning; the real old applied 17-file inverse is separately verified. No approval or source success is fabricated.',
    'Prior source/bundled 72-journey and P95 measurements retain their original source epochs; this admission followup does not claim new performance qualification.'
])
status['next'] = ['Continue independent project source and returned-diff/diagnostic bounds under a frozen contract and actual before-change baseline; measure remaining child/control RSS scope.', 'R16 root cause, full GPU frame association and original failures remain unresolved; second physical output remains DEFERRED_NOT_RUN.', 'Formal R17/R18 dependencies and accepted progress 33/48 remain unchanged.']
status['record'] = relative + '/record.json'
assert status['cases'] == old['cases'] and status['formalProgress'] == old['formalProgress'] and status['formalDependencies'] == old['formalDependencies']

documents = prior['documents']; before_hashes = {p: sha(p) for p in documents}
ledger = copy.deepcopy(read(documents[0])['currentOriginalRustIgnoredExecutions'])
for p in documents:
    shutil.copyfile(ROOT / p, out / Path(p).name)
    assert read(p)['r17IndependentConstructionSourceDrift']['statusDocument'] == ref(status_path)
write(status_path, status)
for p in documents:
    d = read(p); port = d['r17IndependentConstructionSourceDrift']; port['statusDocument'] = ref(status_path); port['sourceChanges'] = status['sourceChanges']; write(p, d)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
for p in documents:
    current = read(p); previous = read(out / Path(p).name)
    port = current.pop('r17IndependentConstructionSourceDrift'); before = previous.pop('r17IndependentConstructionSourceDrift')
    assert current == previous, p
    assert port.pop('statusDocument') == ref(status_path); before.pop('statusDocument')
    assert port.pop('sourceChanges') == status['sourceChanges']; before.pop('sourceChanges'); assert port == before
for p in documents[:2]: assert read(p)['currentOriginalRustIgnoredExecutions'] == ledger
verify(prior['protectedHashes'])
mirrors = read('artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/mirror-inputs.json')
for p in mirrors: assert absolute(p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
for p, c in changes.items(): assert sha(p) == c['afterSha256']
record = dict(identity='r17-changeset-admission-record/1', status='RECORDED_AND_POST_WRITE_VERIFIED', priorRecord=ref(prior_path), statusDocument=ref(status_path), documents=documents, beforeDocumentHashes=before_hashes, afterDocumentHashes={p: sha(p) for p in documents}, protectedHashes=prior['protectedHashes'], followup=followup, checks=dict(originalCasesPreserved=24, formalProgressUnchanged=True, originalLedgerUnchanged=True, mirrors=len(mirrors), protectedPaths=len(prior['protectedHashes'])), qualification='NOT_RUN', formalAdmission=False)
write(relative+'/record.json', record)
print(json.dumps(dict(record=relative+'/record.json', status=record['status'], productChanges=4, sourceChanges=len(status['sourceChanges']), formalProgress=status['formalProgress'])))
