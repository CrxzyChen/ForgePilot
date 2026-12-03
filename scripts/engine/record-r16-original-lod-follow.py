"""Record audited scoped results while preserving frozen acceptance failures."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-original-player-lod-follow-tests'
run = BASE / 'prepared-2el13iiy'
prior_record = ROOT / 'artifacts/engine-functional/r16-original-player-residency-integrity-tests/adapter-record-ufwtfvy9'
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


old_record = read(prior_record / 'record.json')
documents = old_record['documents']
previous = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']
assert previous == old_record['port']
assert previous['identity'] == 'r16-current-original-rust-ignored-executions/14'
audit = read(run / 'audit-result.json')
assert audit['status'] == 'PASS_EVIDENCE_AUDIT_SIX_ORIGINAL_LOD_FOLLOW_IDENTITIES_ONLY'
assert len(audit['nativeOutcomes']) == 6 and all(c['status'] == 'PASS' for c in audit['nativeOutcomes'])
assert not audit['nativeFailures'] and not audit['failures'] and not audit['skips'] and not audit['changedInputs']
for p, h in audit['hashes'].items():
    assert digest(p) == h, p
protected = copy.deepcopy(old_record['protectedHashes'])
for p, h in protected.items():
    assert digest(ROOT / p) == h, p
port = copy.deepcopy(previous)
port['priorIdentity'], port['priorStatus'] = port['identity'], port['status']
port['identity'] = 'r16-current-original-rust-ignored-executions/15'
port['status'] = 'SIXTY_FOUR_ORIGINAL_IDENTITIES_SIXTY_TWO_SELECTED_PASS_TWO_FAIL_WITH_VERIFIED_LOD_FOLLOW_BATCH'
port['date'] = '2026-10-10'
receipt = str((run / 'audit-result.json').relative_to(ROOT)).replace('\\', '/')
port['receipts'].append(receipt)
port['receiptSha256'][receipt] = digest(run / 'audit-result.json')
for name in ('contract.json', 'audit-contract.json'):
    port['contracts'].append(str((run / name).relative_to(ROOT)).replace('\\', '/'))
for case in audit['nativeOutcomes']:
    identity = dict(target='player', name=case['id'])
    assert identity not in port['selectedOriginalIgnoredIdentities']
    port['selectedOriginalIgnoredIdentities'].append(identity)
port['selectedOriginalIgnoredIdentityCount'] += 6
port['passedOriginalIgnoredIdentityCount'] += 6
port['currentByteBoundOriginalIgnoredIdentityCount'] += 6
port['remainingWithoutSelectedCurrentNamedExecution'] -= 6
port['directOriginalHarnessCaseExecutions'] += 6
port['directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes'] += 6
port['scopedNativeTestProcesses'] += 6
port['scopedAuditCases'] += len(audit['cases'])
port['detachedFalseExecutionRejections'] += len(audit['controls'])
port['originalAssertionMacroCounts'].update(boneLodPreparedSourceCache=15, boneLodSharedCapture=2,
    boneLodReducedRender=19, ikFollowRender=2, lodSharedCapture=2, lodHeldRender=7)
port['sourceEpoch'] += ' Six additional unchanged original native cache/capture/boneLOD/follow/heldLOD identities now pass on the same1682 current source/debug binary. Current-source distinct identities22 (21 selected passes/1 strict NVIDIA node failure), older42 prior-source unchanged. Selected-outcome eligible direct harnesses76; diagnostic exclusions remain2.'
port['scope'] += ' A six-case private native LOD/follow/cache/capture batch passes with56 independent byte-identical neutral copies, root-only JSON projections, currentTS exact shared capture references,47 preserved historical body macros,14 actual defaultNVIDIA/Vulkan contexts,7 independently exact RGBA pairs,5 scoped audit cases and45 false-execution/device rejection controls. Actual window minimize, public SDK support, whole default112 suite/StudioGPU/RSS/source-host/formal admission remain NOT_RUN; selected native count64/62PASS/2FAIL, remaining48, current-source22/prior-source42.'
projection = read(run / 'fixture-projection.json')
port['lodFollowSupplement'] = dict(identity='r16-original-player-lod-follow-supplement/1', status=audit['status'], receipt=receipt,
    nativeReceipt=str((run / 'result.json').relative_to(ROOT)).replace('\\', '/'), nativeOutcomes=audit['nativeOutcomes'],
    currentTsReference=str((run / 'current-ts-reference.json').relative_to(ROOT)).replace('\\', '/'),
    testBuildBinding=read(run / 'contract.json')['testBuildBinding'], currentSourceInputCount=1682,
    byteIdenticalResourceCopies=len(projection['copies']), rootOnlyFixtureProjections=len(projection['projections']),
    originalAssertions=audit['originalAssertions'], originalHistoricalTestBodyMacroAssertions=47,
    actualHardwareGpuContexts=audit['actualHardwareGpuContexts'], actualAdapterRaw=audit['actualAdapterRaw'],
    independentExactRgbaComparisons=audit['independentExactRgbaComparisons'], measuredPixelObservations=audit['measuredPixelObservations'],
    nativeReports=audit['nativeReports'], scopedAuditCaseCount=len(audit['cases']), detachedControlCount=len(audit['controls']),
    productSourceChanged=False, productReleaseRebuilt=False, originalCriteriaOracleAndBudgetsUnchanged=True,
    historicalProjectSdkAdmission=False, publicSdkSupportEstablished=False, actualWindowMinimize='NOT_RUN',
    StudioMemoryLeakRootCause='UNRESOLVED', wholeRustRegressionQualification='NOT_RUN', qualification='NOT_RUN', formalAdmission=False,
    scope=read(run / 'contract.json')['scope'])
gap = '2026-10-10: Six additional unchanged original player tests pass: boneLOD source cache/shared capture/reduced render, IK follower render, LOD shared capture/held clip. Current1682 source-bound debug binary reused;56 independent neutral resource copies and6 root-only DTO projections, currentTS captures exactly match original expected closures.47 historical body macros retained;14 actual NVIDIA/Vulkan contexts and7 exported exact RGBA comparisons audited. Bone motion52416 channel bytes, follower346 RGBA pixels, held/full15 difference10374 channel bytes, next-boundary10488 channel bytes; stale hashes rejected and original release/cache checks reached.5 scoped evidence checks and45 false-execution/device controls pass. Original64 selected identities:62PASS/2FAIL,48 without selected execution; current-source22/prior-source42. Original default112 ignores, both unresolved selected failures, four formal closing failures, pending exact-fit proposal/R17 approval, deferred second audio output and formal33/48 remain unchanged. This private native evidence does not establish legacy project/publicSDK support, real window minimize, Studio mainGPU/RSS qualification or memory leak cause.'
append = dict(gaps=[gap], evidencePointers=['/currentOriginalRustIgnoredExecutions/receipts/18'], diagnosticPointers=['/currentOriginalRustIgnoredExecutions/receipts/18'])
before_hashes = {}
for name in documents:
    before_hashes[name] = digest(ROOT / name)
    shutil.copyfile(ROOT / name, out / Path(name).name)
shutil.copyfile(prior_record / 'mirror-inputs.json', out / 'mirror-inputs.json')
verify = (prior_record / 'verify-record.py').read_text(encoding='utf8')
replacements = {
    "== 58": "== 64", "== 54": "== 48", "== 56": "== 62",
    "port['currentByteBoundOriginalIgnoredIdentityCount'] == 16": "port['currentByteBoundOriginalIgnoredIdentityCount'] == 22",
    "len(port['receipts']) == 18": "len(port['receipts']) == 19",
    "port['scopedAuditCases'] == 81": "port['scopedAuditCases'] == 86",
    "port['detachedFalseExecutionRejections'] == 483": "port['detachedFalseExecutionRejections'] == 528",
    "port['directOriginalHarnessCaseExecutions'] == 72": "port['directOriginalHarnessCaseExecutions'] == 78",
    "port['scopedNativeTestProcesses'] == 76": "port['scopedNativeTestProcesses'] == 82",
    "port['directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes'] == 70": "port['directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes'] == 76",
    "len(scripts) == 3": "len(scripts) == 4",
    "currentByteBoundOriginalIdentities=16": "currentByteBoundOriginalIdentities=22",
    "selectedOriginalIdentities=58": "selectedOriginalIdentities=64",
    "latestSelectedNativePassed=56": "latestSelectedNativePassed=62",
    "originalCasesWithNoSelectedNamedExecution=54": "originalCasesWithNoSelectedNamedExecution=48",
    "directOriginalHarnessExecutions=72": "directOriginalHarnessExecutions=78",
    "originalEligibleHarnessExecutions=70": "originalEligibleHarnessExecutions=76",
    "totalNativeTestProcesses=76": "totalNativeTestProcesses=82",
}
for old, new in replacements.items():
    assert old in verify, old
    verify = verify.replace(old, new)
check = '''
new_supplement = port['lodFollowSupplement']
assert len(new_supplement['nativeOutcomes']) == 6 and all(c['status'] == 'PASS' for c in new_supplement['nativeOutcomes'])
assert new_supplement['byteIdenticalResourceCopies'] == 56 and new_supplement['rootOnlyFixtureProjections'] == 6
assert new_supplement['originalHistoricalTestBodyMacroAssertions'] == 47 and new_supplement['actualHardwareGpuContexts'] == 14
assert new_supplement['scopedAuditCaseCount'] == 5 and new_supplement['detachedControlCount'] == 45
assert len(new_supplement['independentExactRgbaComparisons']) == 7
assert all(c['differingRgbaChannels'] == 0 for c in new_supplement['independentExactRgbaComparisons'])
assert new_supplement['publicSdkSupportEstablished'] is False and new_supplement['historicalProjectSdkAdmission'] is False
assert new_supplement['actualWindowMinimize'] == 'NOT_RUN' and new_supplement['StudioMemoryLeakRootCause'] == 'UNRESOLVED'
'''
verify = verify.replace("scripts = record['newPythonScripts']", check + "\nscripts = record['newPythonScripts']")
(out / 'verify-record.py').write_text(verify, encoding='utf8')
record = dict(identity='r16-original-player-lod-follow-evidence-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION', documents=documents,
    beforeDocumentHashes=before_hashes, protectedHashes=protected, port=port, acceptanceAppend=append,
    newPythonScripts=['scripts/engine/prepare-r16-original-lod-follow.py', 'scripts/engine/run-r16-original-lod-follow.py', 'scripts/engine/check-r16-original-lod-follow.py', str((out / 'verify-record.py').relative_to(ROOT)).replace('\\','/')],
    launcherCorrection=old_record['launcherCorrection'], qualification='NOT_RUN', formalAdmission=False,
    postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record)
for name in documents[:2]:
    data = read(ROOT / name)
    assert data['currentOriginalRustIgnoredExecutions'] == previous
    assert data['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] == previous
    data['currentOriginalRustIgnoredExecutions'] = port
    data['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] = port
    write(ROOT / name, data)
data = read(ROOT / documents[2])
case = next(c for c in data['cases'] if c['id'] == 'P86-02-C3')
for key, rows in append.items():
    case.setdefault(key, []).extend(rows)
write(ROOT / documents[2], data)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
subprocess.run(['node', '--check', 'scripts/engine/reference-r16-original-lod-follow.mjs'], cwd=ROOT, check=True, timeout=30)
completed = subprocess.run(['python', str(out / 'verify-record.py')], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=60)
(out / 'verification-stdout.txt').write_text(completed.stdout, encoding='utf8')
(out / 'verification-stderr.txt').write_text(completed.stderr, encoding='utf8')
assert completed.returncode == 0, str(out / 'verification-stderr.txt')
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'
write(out / 'record.json', record)
print(json.dumps(dict(record=str(out), status=record['status'], verification=read(out / 'post-write-verification.json'))))
