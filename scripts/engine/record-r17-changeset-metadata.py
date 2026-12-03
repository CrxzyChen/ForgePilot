"""Record bounded submitted metadata and retain formal round dependencies."""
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
    return dict(receipt=p.relative_to(ROOT).as_posix(), receiptSha256=sha(p))
def write(p, value): absolute(p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf8'))
def verify(bindings):
    for p, h in bindings.items(): assert sha(p) == h, p
def gate(p, count):
    r = read(p)
    assert r['status'] == 'PASS' and len(r['cases']) == count and not r['failures'] and not r['skips'] and not r.get('changedInputs', [])
    assert all(c['status'] == 'PASS' for c in r['cases'])
    verify({**r['hashes'], **r.get('artifactHashes', {})})
    return {**ref(p), 'status': 'PASS', 'scope': r['scope'], 'cases': r['cases'], 'currentWholeRecordedClosure': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}

prior_path = 'artifacts/engine-functional/r17-diagnostic-return-record/record-ut1p2wpi/record.json'
prior = read(prior_path)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
status_path = 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assert sha(status_path) == prior['statusDocument']['receiptSha256']
verify(prior['protectedHashes'])
preparation_path = 'artifacts/engine-functional/r17-changeset-metadata-preparation/prepared-quekniw1/preparation.json'
preparation = read(preparation_path)
assert preparation['status'] == 'FROZEN_BEFORE_PRODUCT_EDITS' and preparation['acceptedBefore'] == 6
assert preparation['priorRecord'] == ref(prior_path)
contracts = preparation['contracts'] + [ref('docs/design/R17-METADATA-CHECKER-CORRECTION-v2.json')]
for c in contracts: assert c == ref(c['receipt'])
baseline_path = preparation['baseline']['receipt']
assert preparation['baseline'] == ref(baseline_path)
baseline = read(baseline_path)
assert baseline['scope'] == 'BASELINE' and baseline['status'] == 'FAIL' and len(baseline['cases']) == len(baseline['failures']) == 3
assert not baseline['skips'] and not baseline['changedInputs']
assert set(baseline['sourceSnapshots']) == set(baseline['hashes'])
for p, s in baseline['sourceSnapshots'].items(): assert sha(absolute(baseline_path).parent / s) == baseline['hashes'][p], p
verify(baseline['artifactHashes'])
observations = read(next(iter(baseline['artifactHashes'])))['observations']
assert len(observations) == 3 and sum(o['status'] == 'ACCEPTED' for p in observations for o in p['outcomes']) == 6
assert all(p['submittedTextBytes'] > 262144 for p in observations)

support = {
    'metadataAdmission': gate('artifacts/engine-functional/R17/P88-01-changeset-metadata/run-srGv6A/result.json', 9),
    'metadataLegacyParity': gate('artifacts/engine-functional/R17/P88-01-metadata-legacy-parity/run-IKv1RE/result.json', 2),
    'metadataMcp': gate('artifacts/engine-functional/R17/P88-01-metadata-mcp/run-SHrHlR/result.json', 1),
    'metadataTaskIngress': gate('artifacts/engine-functional/R17/P88-01-metadata-task-ingress/run-sINDkG/result.json', 1),
    'originalAdmission': gate('artifacts/engine-functional/R17/P88-01-changeset-admission/run-VCRTUm/result.json', 4),
    'originalInputCharge': gate('artifacts/engine-functional/R17/P88-01-changeset-input-charge/run-KVIxso/result.json', 3),
    'originalDiff': gate('artifacts/engine-functional/R17/P88-01-changeset-diff/run-kl87BN/result.json', 8),
    'originalTransactions': gate('artifacts/engine-functional/R17/P88-01-changeset-regressions/run-TyoSA9/result.json', 3),
    'dependencyGuard': gate('artifacts/r10-architecture/P68-01/run-hL3PYG/result.json', 4),
}
assert [c['id'] for c in baseline['cases']] == [c['id'] for c in support['metadataAdmission']['cases'][:3]]
for c in support['metadataAdmission']['cases'][:3]:
    assert c['details']['sourceWrites'] == c['details']['persistedProposals'] == 0 and c['details']['scratchCleaned']
    assert len(c['details']['outcomes']) == 2
    for o in c['details']['outcomes']:
        assert o['status'] == 'REJECTED' and o['code'] == 'CHANGESET_METADATA_BUDGET_EXCEEDED'
        assert o['details']['maxMetadataBytes'] == 262144 and isinstance(o['details']['field'], str)
for c in support['metadataAdmission']['cases'][3:7]:
    assert c['details']['exactMetadataBytes'] == 262144 and c['details']['oneByteOver'] == 262145
    assert c['details']['actualDirectAndShared'] and c['details']['bothTextFields']
legacy = support['metadataLegacyParity']['cases'][1]['details']
assert legacy['oldStoredMetadataBytes'] > 262144 and legacy['restoredOwnedPaths'] == 1 and legacy['approvalStillRequired'] and legacy['unrelatedSourcePreserved'] and legacy['oldRecordUnchanged']
assert support['metadataLegacyParity']['cases'][0]['details']['proposalsCompared'] == 3
domain_path = support['originalTransactions']['cases'][0]['details']['receipt']
domain = read(domain_path)
assert domain['passed'] and domain['commands'] == 5
verify(domain['sources'])
assert len(support['originalTransactions']['cases'][2]['details']['checks']) == 8
type_path = 'artifacts/engine-functional/r17-changeset-metadata-verification/run-JXloYV/result.json'
types = read(type_path)
assert types['status'] == 'PASS' and types['diagnostics'] == types['lintExitCode'] == 0 and len(types['roots']) == 5
verify({**types['hashes'], **types['artifactHashes']})
support['typeLint'] = {**ref(type_path), 'status': 'PASS', 'scope': 'One production and four scoped assertion roots, TypeScript and lint', 'roots': types['roots'], 'currentWholeRecordedClosure': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}
failure_path = 'artifacts/engine-functional/R17/P88-01-changeset-metadata/run-HuX6RI/result.json'
failure = read(failure_path)
assert failure['status'] == 'FAIL' and len(failure['failures']) == 1 and not failure['skips'] and not failure['changedInputs']
assert failure['failures'][0]['id'] == 'rejected-persistence-and-later-approval-required'
assert 'StudioChangeSetService.apply' in failure['failures'][0]['error']
verify({**failure['hashes'], **failure['artifactHashes']})
assert [c['id'] for c in failure['cases']] == [c['id'] for c in support['metadataAdmission']['cases']]

base = ROOT / 'artifacts/engine-functional/r17-changeset-metadata-record'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
relative = out.relative_to(ROOT).as_posix()
shutil.copyfile(ROOT / status_path, out / Path(status_path).name)
old = read(status_path)
status = copy.deepcopy(old)
changes = {}
for i, c in enumerate(preparation['changes']):
    assert sha(c['beforeSnapshot']) == c['beforeSha256']
    after = out / f'{i}-after.ts'
    shutil.copyfile(ROOT / c['path'], after)
    changes[c['path']] = dict(beforeSha256=c['beforeSha256'], beforeSnapshot=ref(c['beforeSnapshot']), afterSha256=sha(c['path']), afterSnapshot=ref(after))
assert len(changes) == 1
historical = {}
for key, item in status['support'].items():
    r = read(item['receipt'])
    drift = [p for p, h in {**r.get('hashes', {}), **r.get('artifactHashes', {})}.items() if sha(p) != h]
    if drift:
        historical[key] = drift
        item['currentWholeRecordedClosure'] = False
        item['applicability'] = 'Preserved at its recorded source epoch. Submitted metadata admission changes the authoring closure; no current whole-source or performance readmission is inferred.'
for p, c in changes.items():
    assert status['sourceChanges'][p]['afterSha256'] == c['beforeSha256']
    status['sourceChanges'][p]['afterSha256'] = c['afterSha256']
assert len(status['sourceChanges']) == 54
status['support'].update({'changesetMetadata/' + k: v for k, v in support.items()})
status['supplementalContracts'].extend(contracts)
status['originalFrozenContractSourceDrift'] = [dict(path=p, frozenSha256=h, currentSha256=sha(p)) for p, h in read('docs/design/R17-AUTHORING-CONTRACT-v1.json')['sourceHashes'].items() if sha(p) != h]
status['currentRawControlMeasurement']['currentWholeRecordedClosure'] = False
status['currentRawControlMeasurement']['applicability'] = 'Prior source/bundled measurements preserved. Current fixed P95 and control/child RSS qualification are NOT_RUN after admission changes.'
status['verification']['currentWholeRecordedClosure'] = False
followup = dict(identity='r17-changeset-metadata-followup/1', priorRecord=ref(prior_path), priorStatusSnapshot=ref(out / Path(status_path).name), preparation=ref(preparation_path), contracts=contracts, baseline=preparation['baseline'], baselineCasesFailed=3, directAndSharedAcceptedBefore=6, sourceChanges=changes, support=support, historicalWholeClosureDrift=historical, checkerCorrection=dict(preservedFailure=ref(failure_path), originalCheckerUnchanged=True, correctedChecker='scripts/engine/check-r17-changeset-metadata-v2.ts', sameCasesAndAssertions=True, productEditsForCorrection=0), claim='Submitted summary, semantic command and optional description strings admit exact aggregate flat-array JSON UTF-8 <=262144 bytes before trim/clone/task transport. No truncated successful proposal; structured errors remain field-addressed. Actual direct/shared/MCP/task entries and later unapproved persistence are verified. Admitted proposal semantics equal the actual frozen implementation. New bounded-label reviewed inverse can recover an actual old oversized-label transaction.', limitBytes=262144, measurement='Submitted flat text array, not complete returned DTO, envelope or retained old record size', currentPerformanceMeasurement='NOT_RUN', completeBudgetEnforcement='NOT_IMPLEMENTED', qualification='NOT_RUN', formalAdmission=False)
status['followups'].append(followup)
status['preservedFailures'].extend([preparation['baseline'], ref(failure_path)])
status['implementation'].append('Submitted ChangeSet summary, command and description text now has a separate exact aggregate 256 KiB JSON UTF-8 admission before trim, clone or task transport. Actual direct/shared/MCP/task rejection produces field-addressed errors. Admitted trim/fallback/hash/diff semantics and old oversized-label transaction source recovery remain verified through original approval paths.')
obsolete = 'Ordinary source, aggregate file-diff and source-diagnostic array bounds have scoped implementation evidence. Summary/description size, build/replay/test error details, complete command/MCP envelopes and control/child RSS qualification remain unimplemented or unmeasured.'
assert obsolete in status['limitations']
status['limitations'].remove(obsolete)
status['limitations'].extend([
    'Ordinary source, aggregate file-diff, source-diagnostic array and submitted ChangeSet text metadata bounds have scoped implementation evidence. Descriptor/schema returns, build/replay/test error details, complete command/MCP envelopes and control/child RSS qualification remain unimplemented or unmeasured.',
    'Metadata 256 KiB counts the submitted summary/command/description flat array before trim. It is separate from the unchanged 256 KiB file-diff array limit and is not a complete returned DTO/envelope limit. Existing stored oversized labels remain historical and unqualified; only a new bounded-label exact reviewed inverse was tested for their owned-byte recovery.',
    'The first metadata checker used an asynchronous assertion around synchronous apply. Its 8/9 raw FAIL remains; v2 preserves all case identities, budgets and approval code and uses the correct synchronous assertion. The original checker and baseline snapshots are retained.'
])
status['next'] = [
    'Measure current independent authoring control/child RSS and unchanged fixed P95 workloads; preserve budget failures and fix actual costs. Continue remaining descriptor/schema and build/replay/test returned-result admission under frozen contracts and before-change baselines.',
    'R16 root cause, full GPU frame association and original failures remain unresolved; second physical output remains DEFERRED_NOT_RUN.',
    'Formal R17/R18 dependencies and accepted progress 33/48 remain unchanged.'
]
status['record'] = relative + '/record.json'
assert status['cases'] == old['cases'] and status['formalProgress'] == old['formalProgress'] and status['formalDependencies'] == old['formalDependencies']

documents = prior['documents']
before_hashes = {p: sha(p) for p in documents}
ledger = copy.deepcopy(read(documents[0])['currentOriginalRustIgnoredExecutions'])
for p in documents:
    shutil.copyfile(ROOT / p, out / Path(p).name)
    assert read(p)['r17IndependentConstructionSourceDrift']['statusDocument'] == ref(status_path)
write(status_path, status)
for p in documents:
    d = read(p)
    port = d['r17IndependentConstructionSourceDrift']
    port['statusDocument'] = ref(status_path)
    port['sourceChanges'] = status['sourceChanges']
    write(p, d)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
for p in documents:
    current = read(p)
    previous = read(out / Path(p).name)
    port = current.pop('r17IndependentConstructionSourceDrift')
    before_port = previous.pop('r17IndependentConstructionSourceDrift')
    assert current == previous, p
    assert port.pop('statusDocument') == ref(status_path)
    before_port.pop('statusDocument')
    assert port.pop('sourceChanges') == status['sourceChanges']
    before_port.pop('sourceChanges')
    assert port == before_port
for p in documents[:2]: assert read(p)['currentOriginalRustIgnoredExecutions'] == ledger
verify(prior['protectedHashes'])
mirrors = read('artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/mirror-inputs.json')
for p in mirrors: assert absolute(p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
for p, c in changes.items(): assert sha(p) == c['afterSha256']
record = dict(identity='r17-changeset-metadata-record/1', status='RECORDED_AND_POST_WRITE_VERIFIED', priorRecord=ref(prior_path), statusDocument=ref(status_path), documents=documents, beforeDocumentHashes=before_hashes, afterDocumentHashes={p: sha(p) for p in documents}, protectedHashes=prior['protectedHashes'], followup=followup, checks=dict(originalCasesPreserved=24, formalProgressUnchanged=True, originalLedgerUnchanged=True, mirrors=len(mirrors), protectedPaths=len(prior['protectedHashes']), scopedCases=sum(len(s['cases']) for s in support.values() if 'cases' in s), exactCurrentHashesVerified=True), qualification='NOT_RUN', formalAdmission=False)
write(relative + '/record.json', record)
print(json.dumps(dict(record=relative + '/record.json', status=record['status'], productChanges=1, sourceChanges=len(status['sourceChanges']), scopedCases=record['checks']['scopedCases'], formalProgress=status['formalProgress'])))
