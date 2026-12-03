"""Record dispatch-only timing evidence without promoting Release or Studio qualification."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-original-skin-timestamps'
run = BASE / 'prepared-qfj3w8fz'
prior = ROOT / 'artifacts/engine-functional/r16-original-player-socket-lighting-tests/record-alain3nc'
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


old = read(prior / 'record.json')
documents = old['documents']
previous = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']
assert previous == old['port'] and previous['identity'] == 'r16-current-original-rust-ignored-executions/22'
raw = read(run / 'audit-result.json')
native = read(run / 'result.json')
contract = read(run / 'contract.json')
binding = read(contract['testBuildBinding'])
assert raw['status'] == 'PASS_ORIGINAL_SKIN_TIMESTAMP_EVIDENCE_ONLY'
assert len(raw['cases']) == 5 and len(raw['detachedFalseExecutionRejections']) == 16
assert len(native['cases']) == 1 and native['cases'][0]['status'] == 'PASS' and native['cases'][0]['exitCode'] == 0
for evidence in [raw, native]:
    for p, h in evidence['hashes'].items():
        assert digest(p) == h, p
protected = copy.deepcopy(old['protectedHashes'])
for p, h in protected.items():
    assert digest(ROOT / p) == h, p
audit_path = run / 'audit-result-port.json'
assert not audit_path.exists()
audit = copy.deepcopy(raw)
audit['controls'] = audit['detachedFalseExecutionRejections']
audit['nativeOutcomes'] = native['cases']
audit['changedInputs'] = native['changedInputs']
audit['projectionOfImmutableAudit'] = str(run / 'audit-result.json')
audit['projectionNativeReruns'] = 0
audit['preservedAuditPreflightCorrection'] = str(run / 'audit-preflight-correction.json')
for p in [run / 'audit-result.json', run / 'audit-preflight-correction.json']:
    audit['hashes'][str(p)] = digest(p)
write(audit_path, audit)
port = copy.deepcopy(previous)
port['priorIdentity'], port['priorStatus'] = port['identity'], port['status']
port['identity'] = 'r16-current-original-rust-ignored-executions/23'
port['status'] = 'ONE_HUNDRED_TWO_ORIGINAL_LEDGER_IDENTITIES_NINETY_NINE_SELECTED_PASS_THREE_FAIL_TWENTY_SEVEN_CURRENT_SOURCE_IDENTITIES'
relative = lambda p: str(p.relative_to(ROOT)).replace('\\', '/')
receipt = relative(audit_path)
port['receipts'].append(receipt)
port['receiptSha256'][receipt] = digest(audit_path)
for name in ['contract.json', 'audit-contract.json', 'audit-contract-v2.json']:
    port['contracts'].append(relative(run / name))
selected = dict(target='player', name=contract['id'])
assert selected not in port['selectedOriginalIgnoredIdentities']
port['selectedOriginalIgnoredIdentities'].append(selected)
for key in ['selectedOriginalIgnoredIdentityCount', 'passedOriginalIgnoredIdentityCount', 'currentByteBoundOriginalIgnoredIdentityCount',
            'directOriginalHarnessCaseExecutions', 'directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes', 'scopedNativeTestProcesses']:
    port[key] += 1
port['remainingWithoutSelectedCurrentNamedExecution'] -= 1
port['scopedAuditCases'] += 5
port['detachedFalseExecutionRejections'] += 16
port['sourceEpoch'] += (' One further current-byte-bound original dispatch timestamp test passes on the same opt3 debug binary: '
                        'current27/prior75,selected102/99PASS/3FAIL,10 without execution;120direct/4nested/2default=126scopednative,118eligible/2diagnostic. '
                        'It is not a Release build and does not qualify Studio rendering or frame budgets.')
port['scope'] += (' Original native GPU timestamp case passed unchanged:5historicalbodymacros,one actual NVIDIA RTX3060Laptop/Vulkan context, '
                  '1024/16384/65536vertices,100ticks per count/10warmup/90measured,600first-or-last analytic GPU vertex readbacks reached at original1e-5. '
                  'Dispatch median/p95/max and CPU validate/allocate/encode and submit/readback-inclusive producer summaries are observations only. '
                  'Raw timestamps/readbacks are not exported; explicitbufferbytes are logical allocation, not VRAM peak. Current1682-source opt3 debug '
                  'profile is explicit; no Release/StudioGPU8ms/frame-rate/RSS/SDK/two-host/formal transfer. Five scoped audits/16detached controls. '
                  'A metadata proof-key/vertex-readback label correction was made before native or audit execution with immutable original auditor/contract retained; '
                  'one native execution only, no product/fixture/oracle/budget/tolerance change. Three selected original failures remain.')
port['skinTimestampSupplement'] = dict(
    identity='r16-current-original-skin-timestamps-supplement/1', status=audit['status'], receipt=receipt,
    nativeReceipt=relative(run / 'result.json'), immutableRawAudit=relative(run / 'audit-result.json'),
    contracts=[relative(run / n) for n in ['contract.json', 'audit-contract.json', 'audit-contract-v2.json']],
    currentTestBuildBinding=contract['testBuildBinding'], currentExecutableSha256=binding['sha256'], currentSourceInputCount=1682,
    compilerProfile=binding['compilerProfile'], buildProfile='debug', newCurrentByteBoundSelectedOriginalIdentities=1,
    currentByteBoundSelectedOriginalIdentities=27, priorSourceEpochOriginalIdentities=75, nativeOutcomes=audit['nativeOutcomes'],
    originalHistoricalTestBodyCount=1, originalHistoricalTestBodyMacroAssertions=5, sourceTestIdentitiesRetained=677, sourceMacroAssertionsRetained=4234,
    actualHardwareGpuContexts=1, adapter=audit['report']['adapter'], producerReport=audit['report'],
    measuredGpuSamples=270, warmupDispatches=30, totalDispatches=300, originalAnalyticVertexReadbacksReached=600,
    originalPositionTolerance=1e-5, rawTimestampSamples='NOT_EXPORTED', rawVertexReadbacks='NOT_EXPORTED',
    completeReleasePerformanceQualification='NOT_RUN', StudioMainPassGpuQualification='NOT_RUN',
    preservedAuditPreflightCorrection=audit['preservedAuditPreflightCorrection'], scopedAuditCaseCount=5, detachedControlCount=16,
    additionalNativeExecutions=0, productRebuilt=False, productReleaseRebuilt=False, originalCriteriaOracleAndBudgetsUnchanged=True,
    default112IgnoresUnchanged=True, StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False)
gap = ('2026-10-10: One unchanged original native skin timestamp test passes on current1682-input opt3 debug binary (debug assertions/overflow checks enabled), '
       'actual defaultNVIDIA RTX3060Laptop/Vulkan.5historicalbodymacros retained;300dispatches at1024/16384/65536vertices with10warmup/90measured each, '
       '600first/last analytic vertex readbacks reached at original1e-5. Dispatch-only GPU P95ms0.01024/0.024576/0.062464; '
       'CPU encode and submit/readback-inclusive summaries bound to exact producer stdout/report. No exported raw timestamp/readback streams; '
       'logical buffer sizes are not measured VRAM peak. Explicit Debugopt3 profile, no Release/Studio rendering8ms/frame-rate/RSS/SDK/two-host qualification. '
       'Five audits/16controls. Audit proof-key and readback-label metadata corrected before execution, original auditor/contract retained,one native execution/zero reruns. '
       'Selected102/99PASS/3FAIL,10unexecuted,current27/prior75;120direct/4helpers/2units=126scopednative,118eligible/2diagnostic. '
       'Original three failures/default112ignores/four formal closingFAIL/criteria/budgets/oracles/pending approvals/deferred audio/formal33of48 unchanged;Studio memory root causeUNRESOLVED.')
append = dict(gaps=[gap], evidencePointers=['/currentOriginalRustIgnoredExecutions/receipts/27'], diagnosticPointers=['/currentOriginalRustIgnoredExecutions/receipts/27'])
before = {}
for name in documents:
    before[name] = digest(ROOT / name)
    shutil.copyfile(ROOT / name, out / Path(name).name)
shutil.copyfile(prior / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-original-skin-timestamps-evidence-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION', documents=documents,
              beforeDocumentHashes=before, protectedHashes=protected, port=port, acceptanceAppend=append, priorRecord=str(prior / 'record.json'),
              qualification='NOT_RUN', formalAdmission=False, postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record)
shutil.copyfile(ROOT / 'scripts/engine/verify-r16-original-skin-timestamps-record.py', out / 'verify-record.py')
for name in documents[:2]:
    data = read(ROOT / name)
    assert data['currentOriginalRustIgnoredExecutions'] == previous
    data['currentOriginalRustIgnoredExecutions'] = port
    data['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] = port
    write(ROOT / name, data)
data = read(ROOT / documents[2])
case = next(c for c in data['cases'] if c['id'] == 'P86-02-C3')
for key, rows in append.items():
    case.setdefault(key, []).extend(rows)
write(ROOT / documents[2], data)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
completed = subprocess.run(['python', str(out / 'verify-record.py')], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=60)
(out / 'verification-stdout.txt').write_text(completed.stdout, encoding='utf8')
(out / 'verification-stderr.txt').write_text(completed.stderr, encoding='utf8')
assert completed.returncode == 0, str(out / 'verification-stderr.txt')
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'
write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=read(out / 'post-write-verification.json'))))
