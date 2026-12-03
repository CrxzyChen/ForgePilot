"""Record complete current ordinary Player coverage, preserving separate ignored and formal ledgers."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
PRIOR = ROOT / 'artifacts/engine-functional/r16-color-srgb8-resolve/prepared-15ncxpif/record-sv4oj7qi/record.json'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(p, value):
    Path(p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf8'))


def ref(p):
    return dict(receipt=str(Path(p).relative_to(ROOT)).replace('\\', '/'), receiptSha256=sha(p))


spec, audit, prior = read(BASE / 'contract.json'), read(BASE / 'audit-result.json'), read(PRIOR)
assert audit['status'] == 'PASS_CURRENT_PLAYER_DEFAULT_302_ONLY'
assert len(audit['cases']) == 6 and all(c['status'] == 'PASS' for c in audit['cases'])
assert len(audit['corruptionControls']) == 9 and all(c['status'] == 'REJECTED' for c in audit['corruptionControls'])
assert (audit['nativeTestProcesses'], audit['originalNonignoredBodyExecutions'], audit['passedOriginalNonignoredBodies'], audit['failedOriginalNonignoredBodies'], audit['compiledIgnoredBodies'], audit['executedIgnoredBodies']) == (1, 302, 302, 0, 110, 0)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
for p, h in audit['hashes'].items():
    assert sha(p) == h, p
for p, h in prior['protectedHashes'].items():
    assert sha(ROOT / p) == h, p
docs = prior['documents']
original = read(ROOT / docs[0])['currentOriginalRustIgnoredExecutions']
assert original == prior['unchangedOriginalLedgerPort']
port = dict(identity='r16-current-player-default-302-suite/1', status='PASS_CURRENT_PLAYER_DEFAULT_302_ONLY',
    contract=ref(BASE / 'contract.json'), result=ref(BASE / 'result.json'), audit=ref(BASE / 'audit-result.json'),
    preservedPreActorPrepareFailure=ref(ROOT / 'artifacts/engine-functional/r16-current-player-default-suite/preparation-failure-xp7task0/failure.json'),
    testExecutableSha256=spec['testExecutableSha256'], compilerProfile=spec['compilerProfile'], sourceInputCount=1682,
    sourceAndArtifactBindings=len(audit['hashes']), independentAuditCases=6, rejectedCorruptionControls=9,
    currentDefaultSuiteNativeProcesses=1, metadataListProcesses=2, metadataExecutedTests=0,
    compiledOriginalIdentities=412, selectedNonignoredOriginalBodies=302, actualNonignoredPassed=302, actualNonignoredFailed=0,
    originalCompiledIgnoreMarkers=110, ignoredOriginalBodiesExecuted=0, ignoredOriginalBodiesAccepted=False,
    nativeHarnessSeconds=audit['harnessSeconds'], originalNativeBodyRetries=0, productSourceChanged=False, originalAssertionsChanged=False,
    separateDomain='This one unfiltered current-default Player process is separate from the selected ignored 112-identity/140-process ledger. No additional ignored test or whole-Rust acceptance is inferred.',
    originalSelectedRustLedgerChanged=False, wholeRustRegressionQualification='NOT_RUN', ReleaseWindowSdkQualification='NOT_RUN',
    StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False, scope=spec['scope'])
note = ('2026-10-11: Current byte-bound Player opt3 debug/assertions-enabled test snapshot ran the complete original unfiltered ordinary suite once: '
    '302 original nonignored bodies PASS, 0 FAIL; all 110 original ignore markers retained and NOT_EXECUTED_NOT_ACCEPTED, 0 filtered. '
    '412 compiled identities and all 1682 current source inputs match; the single actual parent is terminal, harness 25.64s. '
    'Six independent coverage/binding checks and nine corruption rejections PASS. The preparer syntax failure is preserved before any metadata/native actor; no native-body retry or test/assertion/fixture modification. '
    'This separate current-default suite process does not alter the selected ignored 112/109/3/37/140 ledger, establish all-crate/ignored/Release/SDK/window acceptance, or complete Rust/R16 qualification. '
    'Formal 33/48, R16 3/6, original four closing FAIL, all frozen budgets, physical-second-output deferral and pending decisions remain unchanged.')
append = dict(gaps=[note], evidencePointers=['/currentPlayerDefaultSuite/audit/receipt'], diagnosticPointers=['/currentPlayerDefaultSuite/result/receipt'])
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))
before = {}
for p in docs:
    before[p] = sha(ROOT / p)
    shutil.copyfile(ROOT / p, out / Path(p).name)
shutil.copyfile(PRIOR.parent / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-current-player-default-suite-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION', documents=docs,
    beforeDocumentHashes=before, protectedHashes=copy.deepcopy(prior['protectedHashes']), port=port, acceptanceAppend=append,
    unchangedOriginalLedgerPort=original, priorRecord=str(PRIOR), qualification='NOT_RUN', formalAdmission=False)
write(out / 'record.json', record)
for p in docs[:2]:
    d = read(ROOT / p)
    assert 'currentPlayerDefaultSuite' not in d
    d['currentPlayerDefaultSuite'] = port
    d['currentR16ClosingAssembly']['playerDefaultSuite'] = port
    write(ROOT / p, d)
d = read(ROOT / docs[2])
case = next(c for c in d['cases'] if c['id'] == 'P86-02-C1')
for k, v in append.items():
    case.setdefault(k, []).extend(v)
write(ROOT / docs[2], d)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
for p in docs[:2]:
    d = read(ROOT / p)
    assert d['currentOriginalRustIgnoredExecutions'] == d['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] == original
    assert d.pop('currentPlayerDefaultSuite') == d['currentR16ClosingAssembly'].pop('playerDefaultSuite') == port
    assert d == read(out / Path(p).name), p
old, new = read(out / Path(docs[2]).name), read(ROOT / docs[2])
oc = next(c for c in old['cases'] if c['id'] == 'P86-02-C1')
nc = next(c for c in new['cases'] if c['id'] == 'P86-02-C1')
for k, v in append.items():
    assert nc[k] == oc.get(k, []) + v
    if k in oc:
        nc[k] = copy.deepcopy(oc[k])
    else:
        nc.pop(k)
assert old == new
mirrors = read(out / 'mirror-inputs.json')
assert len(mirrors) == 27
for p in mirrors:
    assert (ROOT / p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
for p, h in prior['protectedHashes'].items():
    assert sha(ROOT / p) == h, p
for p, h in audit['hashes'].items():
    assert sha(p) == h, p
for v in port.values():
    if isinstance(v, dict) and 'receipt' in v:
        assert sha(ROOT / v['receipt']) == v['receiptSha256']
assert original['identity'] == 'r16-current-original-rust-ignored-executions/27'
assert (original['selectedOriginalIgnoredIdentityCount'], original['passedOriginalIgnoredIdentityCount'], len(original['failedOriginalIgnoredIdentities']), original['currentByteBoundOriginalIgnoredIdentityCount'], original['scopedNativeTestProcesses']) == (112, 109, 3, 37, 140)
assert original['physicalSecondOutput'] == 'DEFERRED_NOT_RUN'
assert read(ROOT / 'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['ownerApproval'] is None
assert read(ROOT / 'artifacts/engine-functional/r16-original-player-cache-residency/prepared-yg7lx007/budget-measurement-proposal.json')['ownerApproval'] is None
verification = dict(status='PASS_RECORDED_CURRENT_DEFAULT_302_ONLY', mirrors=27, sourceAndArtifactBindings=len(audit['hashes']), protectedPaths=len(prior['protectedHashes']),
    currentDefaultSuiteNativeProcesses=1, passedNonignoredBodies=302, ignoredNotExecuted=110, formalProgress=33,
    originalIgnoredLedgerChanged=False, productChanged=False, qualification='NOT_RUN', formalAdmission=False)
write(out / 'post-write-verification.json', verification)
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'
write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=verification)))
