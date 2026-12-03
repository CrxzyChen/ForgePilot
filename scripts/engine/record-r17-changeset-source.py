"""Record scoped source admission and corrected observers; no formal promotion."""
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
def baseline(p, count):
    r = read(p)
    assert r['scope'] == 'BASELINE' and r['status'] == 'FAIL' and len(r['cases']) == len(r['failures']) == count and not r['skips'] and not r['changedInputs']
    assert set(r['sourceSnapshots']) == set(r['hashes'])
    for source, snapshot in r['sourceSnapshots'].items():
        assert sha(absolute(p).parent / snapshot) == r['hashes'][source], source
    verify(r['artifactHashes'])
    return r

prior_path = 'artifacts/engine-functional/r17-changeset-admission-record/record-m86zafne/record.json'
prior = read(prior_path); assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
status_path = 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assert sha(status_path) == prior['statusDocument']['receiptSha256']; verify(prior['protectedHashes'])
preparation_path = 'artifacts/engine-functional/r17-changeset-source-preparation/prepared-vbk85foc/preparation.json'
preparation = read(preparation_path)
assert preparation['status'] == 'FROZEN_BEFORE_PRODUCT_EDITS'
assert sha(preparation['contract']['receipt']) == preparation['contract']['receiptSha256']
assert sha(preparation['baseline']['receipt']) == preparation['baseline']['receiptSha256']
before = baseline(preparation['baseline']['receipt'], 5)
observations = read(next(iter(before['artifactHashes'])))['observations']
assert len(observations) == 5 and sum(o['status'] == 'ACCEPTED' for probe in observations for o in probe['outcomes']) == 10
link_baseline_path = 'artifacts/engine-functional/R17/P88-01-source-link-order/run-il8TcV/result.json'
link_before = baseline(link_baseline_path, 1)

support = {
    'changesetSource': gate('artifacts/engine-functional/R17/P88-01-changeset-source/run-eNAWpR/result.json', 5),
    'sourceSnapshot': gate('artifacts/engine-functional/R17/P88-01-source-snapshot/run-RDYZ7r/result.json', 7),
    'sourceLinkOrder': gate('artifacts/engine-functional/R17/P88-01-source-link-order/run-vnbkeJ/result.json', 1),
    'sourceInverseFlag': gate('artifacts/engine-functional/R17/P88-01-source-inverse-flag/run-fdjKUW/result.json', 1),
    'sourceLegacyRecovery': gate('artifacts/engine-functional/R17/P88-01-source-legacy-recovery/run-1HFBfI/result.json', 1),
    'sourceWorkerManifest': gate('artifacts/engine-functional/R17/P88-01-source-worker-admission/run-KjvWXy/result.json', 1),
    'changesetRegressions': gate('artifacts/engine-functional/R17/P88-01-changeset-regressions/run-vwwKT8/result.json', 3),
    'changesetAdmission': gate('artifacts/engine-functional/R17/P88-01-changeset-admission/run-gPOlH8/result.json', 4),
    'emptyFileRecovery': gate('artifacts/engine-functional/R17/P88-01-changeset-empty-files/run-GnfuLc/result.json', 2),
    'authoringQueue': gate('artifacts/engine-functional/R17/P88-01-authoring-queue/run-umS2XL/result.json', 2),
    'authoringWorkingCancel': gate('artifacts/engine-functional/R17/P88-01-authoring-working-cancel/run-KiVgjq/result.json', 2),
    'dependencyGuard': gate('artifacts/r10-architecture/P68-01/run-UJNjP8/result.json', 4),
}
assert [c['id'] for c in before['cases']] == [c['id'] for c in support['changesetSource']['cases']]
assert [c['id'] for c in link_before['cases']] == [c['id'] for c in support['sourceLinkOrder']['cases']]
for c in support['changesetSource']['cases']:
    assert c['details']['sourceWrites'] == c['details']['persistedProposals'] == 0
    assert len(c['details']['outcomes']) == 2 and all(o['status'] == 'REJECTED' for o in c['details']['outcomes'])
snapshot = {c['id']: c['details'] for c in support['sourceSnapshot']['cases']}
assert snapshot['exact-32-mib']['sourceBytes'] == 33554432 and snapshot['exact-32-mib']['realSharedAndParentAdmission']
assert snapshot['exact-4096-files']['sourceFiles'] == 4096 and snapshot['exact-4096-files']['realSharedAndParentAdmission']
growth = snapshot['growth-after-metadata-stops-at-actual-byte-ceiling-and-closes-file']
assert growth['actualReadBytes'] > 0 and growth['aggregateActualReadBytes'] == 33554433
assert 0 < growth['maxReadBytes'] <= 65536 and growth['descriptorClosed']
legacy = support['sourceLegacyRecovery']['cases'][0]['details']
assert legacy['oldOwnedFilesRestored'] == 17 and legacy['unrelatedBytesPreserved'] == 33554433
domain_path = support['changesetRegressions']['cases'][0]['details']['receipt']
domain = read(domain_path); assert domain['passed'] and domain['commands'] == 5; verify(domain['sources'])
assert len(support['changesetRegressions']['cases'][2]['details']['checks']) == 8
type_path = 'artifacts/engine-functional/r17-changeset-source-verification/run-P6ML60/result.json'
types = read(type_path); assert types['status'] == 'PASS' and types['diagnostics'] == types['lintExitCode'] == 0 and len(types['roots']) == 12
verify({**types['hashes'], **types['artifactHashes']})
support['typeLint'] = {**ref(type_path), 'status': 'PASS', 'scope': 'Two product roots and ten scoped assertion scripts, TypeScript and lint', 'roots': types['roots'], 'currentWholeRecordedClosure': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}

contracts = ['docs/design/R17-CHANGESET-SOURCE-CONTRACT-v1.json', 'docs/design/R17-SOURCE-GROWTH-OBSERVATION-v2.json', 'docs/design/R17-SOURCE-GROWTH-OBSERVATION-v3.json', 'docs/design/R17-SOURCE-WORKER-OBSERVATION-v2.json']
v1_path = 'artifacts/engine-functional/R17/P88-01-source-snapshot/run-nj9CDP/result.json'
v1 = read(v1_path); old_growth = next(c['details'] for c in v1['cases'] if c['id'] == 'growth-after-metadata-stops-at-actual-byte-ceiling-and-closes-file')
assert v1['status'] == 'PASS' and old_growth['actualReadBytes'] == old_growth['maxReadBytes'] == 0
v2_path = 'artifacts/engine-functional/R17/P88-01-source-snapshot/run-cuufLm/result.json'
v2 = read(v2_path); v2_growth = next(c['details'] for c in v2['cases'] if c['id'] == 'growth-after-metadata-stops-at-actual-byte-ceiling-and-closes-file')
assert v2['status'] == 'PASS' and v2_growth['actualReadBytes'] > 0 and v2_growth['descriptorClosed']
assert [c['id'] for c in v1['cases']] == [c['id'] for c in v2['cases']] == [c['id'] for c in support['sourceSnapshot']['cases']]
worker_old = ['artifacts/engine-functional/R17/P88-01-source-worker-admission/run-LGZxW4/result.json', 'artifacts/engine-functional/R17/P88-01-source-worker-admission/run-ZxNxZN/result.json']
for p in worker_old:
    w = read(p); assert w['status'] == 'PASS' and w['cases'][0]['id'] == support['sourceWorkerManifest']['cases'][0]['id']

base = ROOT / 'artifacts/engine-functional/r17-changeset-source-record'; base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base)); relative = str(out.relative_to(ROOT)).replace('\\', '/')
shutil.copyfile(ROOT / status_path, out / Path(status_path).name)
old = read(status_path); status = copy.deepcopy(old)
changes = {}
for index, c in enumerate(preparation['changes']):
    assert sha(c['beforeSnapshot']) == c['beforeSha256']
    candidate = out / f'{index}-after.ts'; shutil.copyfile(ROOT / c['path'], candidate)
    changes[c['path']] = dict(beforeSha256=c['beforeSha256'], beforeSnapshot=ref(c['beforeSnapshot']), afterSha256=sha(c['path']), afterSnapshot=ref(candidate))
new_path = preparation['newProductPaths'][0]
candidate = out / '1-after.ts'; shutil.copyfile(ROOT / new_path, candidate)
changes[new_path] = dict(new=True, afterSha256=sha(new_path), afterSnapshot=ref(candidate))
assert len(changes) == 2
historical = {}
for key, item in status['support'].items():
    r = read(item['receipt']); bindings = {**r.get('hashes', {}), **r.get('artifactHashes', {})}
    drift = [p for p, h in bindings.items() if sha(p) != h]
    if drift:
        historical[key] = drift; item['currentWholeRecordedClosure'] = False
        item['applicability'] = 'Preserved at its recorded source epoch. Current bounded source capture changes the host/worker closure; no whole-source or performance readmission is inferred.'
for p, c in changes.items():
    if p in status['sourceChanges']:
        assert status['sourceChanges'][p]['afterSha256'] == c['beforeSha256']
        status['sourceChanges'][p]['afterSha256'] = c['afterSha256']
    else: status['sourceChanges'][p] = {k: v for k, v in c.items() if k != 'afterSnapshot'}
assert len(status['sourceChanges']) == 52
status['support'].update({'changesetSource/' + k: v for k, v in support.items() if k not in ('authoringQueue', 'authoringWorkingCancel')})
status['support'].update({k: support[k] for k in ('authoringQueue', 'authoringWorkingCancel')})
status['supplementalContracts'].extend(ref(p) for p in contracts)
status['originalFrozenContractSourceDrift'] = [dict(path=p, frozenSha256=h, currentSha256=sha(p)) for p, h in read('docs/design/R17-AUTHORING-CONTRACT-v1.json')['sourceHashes'].items() if sha(p) != h]
status['currentRawControlMeasurement']['currentWholeRecordedClosure'] = False
status['currentRawControlMeasurement']['applicability'] = 'Original measurements preserved at their source epochs; no current 72-journey, child/control RSS or P95 measurement in this followup.'
status['verification']['currentWholeRecordedClosure'] = False
status['verification']['applicability'] = 'Initial verification preserved; current scoped source verification is in changesetSource support.'
observer_corrections = {
    'zeroReadGrowthV1': {**ref(v1_path), 'rawStatus': v1['status'], 'growthScope': 'INSUFFICIENT_OBSERVER_IDENTITY_NOT_ACCEPTED', 'observedDetails': old_growth, 'correctedV2': ref(v2_path), 'aggregateProofV3': support['sourceSnapshot']},
    'workerScopeV1': dict(rawReceipts=[ref(p) for p in worker_old], unacceptedClaim='All metadata admission before registry construction', acceptedClaim='Oversized project manifest rejected without reading that file', correctedReceipt=ref(support['sourceWorkerManifest']['receipt']), productEdits=0),
    'cachedDomainRegressionV1': dict(rawReceipt=ref('artifacts/engine-functional/R17/P88-01-changeset-regressions/run-8uhBPM/result.json'), oldDomainReceipt=ref('artifacts/r9-changeset-domain-T6UfU1/result.json'), currentDomainReadmission='NOT_ACCEPTED_FROM_CACHED_V1_CASE', currentOriginalDomain=ref(domain_path), correctedExplicitReceipt=support['changesetRegressions']),
}
followup = dict(identity='r17-changeset-source-followup/1', priorRecord=ref(prior_path), priorStatusSnapshot=ref(out / Path(status_path).name), preparation=ref(preparation_path), contracts=[ref(p) for p in contracts], baseline=preparation['baseline'], baselineCasesFailed=5, directAndSharedAcceptedBefore=10, linkBaseline=ref(link_baseline_path), sourceChanges=changes, support=support, observerCorrections=observer_corrections, historicalWholeClosureDrift=historical, claim='Admit ordinary source metadata before snapshot buffers/copies; bound actual aggregate reads, candidate source and asynchronous parent verification. Reuse captured before bytes and preserve the original fingerprint protocol. Reject links before following them. Keep actual single addressed legacy inverse and original approval/revision/journal/crash behavior.', limits=dict(sourceBytes=33554432, sourceFiles=4096, directoriesIncludingRoot=8192, directoryDepthRootZero=128, maximumReadChunkBytes=65536), currentPerformanceMeasurement='NOT_RUN', completeBudgetEnforcement='NOT_IMPLEMENTED', qualification='NOT_RUN', formalAdmission=False)
status['followups'].append(followup)
followup['recordingFailuresBeforeDocumentWrites'] = [ref('artifacts/engine-functional/r17-changeset-source-recording-failure-v1/result.json')]
status['preservedFailures'].extend([preparation['baseline'], ref(link_baseline_path), ref('artifacts/engine-functional/r17-changeset-source-verification/run-gQdOVN/result.json')])
status['implementation'].append('Ordinary ChangeSets now bound original/candidate source to 32 MiB and 4096 files, 8192 directories and depth 128; real streaming reads stop at the aggregate byte limit. The exact captured before bytes are copied and reused for diffs; final parent revalidation is bounded, asynchronous and cancellable. Actual single legacy rollback retains its original recovery checks.')
obsolete = 'This admission slice does not enforce 32 MiB/4096 project source bounds, aggregate 256 KiB diff output, 1 MiB diagnostics, summary/description size or complete control/child RSS budgets.'
assert obsolete in status['limitations']; status['limitations'].remove(obsolete)
status['limitations'].extend([
    'Current ordinary source bounds are implemented and verified in scoped direct/shared/parent cases. Aggregate 256 KiB diff output, 1 MiB diagnostics, summary/description size and complete control/child RSS budgets remain unimplemented or unmeasured.',
    'Legacy recovery is exact owned component/source byte rollback, not source-budget qualification or solver/external-I/O rollback. Only the actual single addressed change.rollback bypasses ordinary bounds; an inverse flag alone does not.',
    'Source-snapshot v1 raw growth PASS observed zero reader bytes and is not accepted for growth proof. Corrected v2 tracks the actual reader; v3 proves exactly 33554433 aggregate bytes. Worker v1 broad scope labels are not accepted beyond their actual oversized project-manifest case.',
    'Original P52 animation check was invoked without its required fixture argument and did not start an actor; no animation approval acceptance is inferred. The available old SDK fixture is not adopted or migrated as current evidence.'
])
status['next'] = ['Continue independent returned-diff/diagnostic bounds under a frozen contract and actual before-change baseline; measure remaining child/control RSS scope.', 'R16 root cause, full GPU frame association and original failures remain unresolved; second physical output remains DEFERRED_NOT_RUN.', 'Formal R17/R18 dependencies and accepted progress 33/48 remain unchanged.']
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
    port = current.pop('r17IndependentConstructionSourceDrift'); before_port = previous.pop('r17IndependentConstructionSourceDrift')
    assert current == previous, p
    assert port.pop('statusDocument') == ref(status_path); before_port.pop('statusDocument')
    assert port.pop('sourceChanges') == status['sourceChanges']; before_port.pop('sourceChanges'); assert port == before_port
for p in documents[:2]: assert read(p)['currentOriginalRustIgnoredExecutions'] == ledger
verify(prior['protectedHashes'])
mirrors = read('artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/mirror-inputs.json')
for p in mirrors: assert absolute(p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
for p, c in changes.items(): assert sha(p) == c['afterSha256']
record = dict(identity='r17-changeset-source-record/1', status='RECORDED_AND_POST_WRITE_VERIFIED', priorRecord=ref(prior_path), statusDocument=ref(status_path), documents=documents, beforeDocumentHashes=before_hashes, afterDocumentHashes={p: sha(p) for p in documents}, protectedHashes=prior['protectedHashes'], followup=followup, checks=dict(originalCasesPreserved=24, formalProgressUnchanged=True, originalLedgerUnchanged=True, mirrors=len(mirrors), protectedPaths=len(prior['protectedHashes']), scopedActualCases=sum(len(s['cases']) for s in support.values() if 'cases' in s), exactCurrentHashesVerified=True), qualification='NOT_RUN', formalAdmission=False)
write(relative+'/record.json', record)
print(json.dumps(dict(record=relative+'/record.json', status=record['status'], productChanges=2, sourceChanges=len(status['sourceChanges']), formalProgress=status['formalProgress'])))
