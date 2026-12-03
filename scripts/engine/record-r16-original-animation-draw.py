"""Record six original draw identities with preserved scope-mismatched fixture failures."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-original-player-animation-draw-tests'
first, alignment = BASE / 'prepared-alamkr0u', BASE / 'aligned-_2b5lc7t'
prior_record = ROOT / 'artifacts/engine-functional/r16-original-player-lod-follow-tests/record-_8x1b14r'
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
assert previous == old_record['port'] and previous['identity'] == 'r16-current-original-rust-ignored-executions/15'
audits = [read(folder / 'audit-result.json') for folder in (first, alignment)]
assert [c['status'] for c in audits[0]['nativeOutcomes']] == ['FAIL', 'FAIL', 'PASS', 'PASS', 'PASS', 'PASS']
assert [c['status'] for c in audits[1]['nativeOutcomes']] == ['PASS', 'PASS']
for audit in audits:
    assert not audit['failures'] and not audit['skips'] and not audit['changedInputs']
    for p, h in audit['hashes'].items():
        assert digest(p) == h, p
protected = copy.deepcopy(old_record['protectedHashes'])
for p, h in protected.items():
    assert digest(ROOT / p) == h, p
latest = copy.deepcopy(audits[0]['nativeOutcomes'])
latest[:2] = copy.deepcopy(audits[1]['nativeOutcomes'])
assert len(latest) == 6 and all(c['status'] == 'PASS' for c in latest)
port = copy.deepcopy(previous)
port['priorIdentity'], port['priorStatus'] = port['identity'], port['status']
port['identity'] = 'r16-current-original-rust-ignored-executions/16'
port['status'] = 'SEVENTY_ORIGINAL_IDENTITIES_SIXTY_EIGHT_SELECTED_PASS_TWO_FAIL_WITH_PRESERVED_DRAW_FIXTURE_FAILURES'
port['date'] = '2026-10-10'
new_receipts = []
for folder in (first, alignment):
    receipt = str((folder / 'audit-result.json').relative_to(ROOT)).replace('\\', '/')
    new_receipts.append(receipt)
    port['receipts'].append(receipt)
    port['receiptSha256'][receipt] = digest(folder / 'audit-result.json')
    for path in sorted(folder.glob('*contract*.json')):
        port['contracts'].append(str(path.relative_to(ROOT)).replace('\\', '/'))
for case in latest:
    identity = dict(target='player', name=case['id'])
    assert identity not in port['selectedOriginalIgnoredIdentities']
    port['selectedOriginalIgnoredIdentities'].append(identity)
for key in ('selectedOriginalIgnoredIdentityCount', 'passedOriginalIgnoredIdentityCount', 'currentByteBoundOriginalIgnoredIdentityCount'):
    port[key] += 6
port['remainingWithoutSelectedCurrentNamedExecution'] -= 6
for key in ('directOriginalHarnessCaseExecutions', 'directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes', 'scopedNativeTestProcesses'):
    port[key] += 8
port['scopedAuditCases'] += sum(len(a['cases']) for a in audits)
port['detachedFalseExecutionRejections'] += sum(len(a['controls']) for a in audits)
port['originalAssertionMacroCounts'].update(originalDrawBatch=7, originalAuthoredProjectDraw=1, originalAuthoredWithoutImport=3,
    originalIkConstraintDraw=3, originalEditedDefinitionDraw=3, originalEditedSkeletonDraw=6)
port['sourceEpoch'] += ' Six additional original draw identities pass on the same1682 current source/debug binary; a first4PASS/2FAIL batch and a fresh2PASS intended-fixture alignment are all preserved. Current distinct source-bound identities28 (27 selected passes/1 strict NVIDIA node failure), older42 prior-source unchanged. Eligibility84 direct original harnesses; diagnostic exclusions2 unchanged.'
port['scope'] += ' Six original animation_draw identities execute on107 independently byte-identical neutral copies and root/output-only private DTO projections: first4PASS/2FAIL, with failures preserved. A mapped-node morph fixture does not exercise the original skinned sample-counter assertion, and an authored clip returns to the same pose at originalticks0/30; independently copied existing skinned morph and edited authored clip fixtures23files pass the unchanged two original tests. No source/SDK/project/criteria/oracle/budget/threshold/tick change. The failed mapped-node variant remains unaccepted and its (0,0) counter must not be claimed as skinned work or resolved general node support. CurrentTS exactly reproduces6 edited/mapped skeleton palettes;23 preserved historical body macros,44 actualNVIDIA/Vulkan contexts,9 independently exact exportedRGBA pairs,10 scoped evidence checks/72 false-execution-device controls. Latest selected original identities70/68PASS/2FAIL, remaining42; current-source28/prior-source42. The original authored-source rebuild equality was reached natively but repeatedtick16 overwrites one file, so no independent exported rebuild pair is claimed. Default112 ignores, four formal closingFAIL, StudioGPU/RSS/two-host/source/SDK/full-options/global qualification stay unaccepted.'
port['animationDrawSupplement'] = dict(identity='r16-original-player-animation-draw-supplement/1', status='SIX_LATEST_SELECTED_PASS_WITH_TWO_PRESERVED_FIXTURE_SCOPE_FAILURES',
    receipts=new_receipts, nativeReceipts=[str((f / 'result.json').relative_to(ROOT)).replace('\\','/') for f in (first, alignment)],
    priorNativeOutcomes=audits[0]['nativeOutcomes'], alignedNativeOutcomes=audits[1]['nativeOutcomes'], latestNativeOutcomes=latest,
    currentTsReferences=[str((f / 'current-ts-reference.json').relative_to(ROOT)).replace('\\','/') for f in (first, alignment)],
    currentSourceInputCount=1682, firstByteIdenticalResourceCopies=107, alignedByteIdenticalResourceCopies=23,
    originalAssertions=audits[0]['originalAssertions'], originalHistoricalTestBodyMacroAssertions=23,
    originalFixtureFailureBranches='SOURCE_PRESERVATION_ONLY_UNREACHED_FIRST_FAILURE_BRANCHES_NOT_CLAIMED_EXECUTED',
    intendedFixtureLatestFullOriginalBodies='ALL_SIX_PASSED_WITH_ORIGINAL_ASSERTIONS',
    nodeMorphVariantQualification='FAIL_PRESERVED_SKINNED_COUNTER_CASE_NOT_NODE_SAMPLING_ADMISSION',
    authoredOriginalFixtureQualification='FAIL_PRESERVED_TICK0_AND30_HAVE_SAME_AUTHORED_POSE',
    selectedFixtureAlignment='EXISTING_SKINNED_MORPH_RESOURCE_AND_MCP_EDITED_AUTHORED_CLIP_COPIED_WITHOUT_RESOURCE_EDITS',
    actualHardwareGpuContexts=sum(a['actualHardwareGpuContexts'] for a in audits),
    actualAdapterRaw=sum((a['actualAdapterRaw'] for a in audits), []),
    independentExactRgbaComparisons=sum((a['independentExactRgbaComparisons'] for a in audits), []),
    measuredPixelObservations=sum((a['measuredPixelObservations'] for a in audits), []),
    nativeReports=sum((a['nativeReports'] for a in audits), []),
    scopedAuditCaseCount=sum(len(a['cases']) for a in audits), detachedControlCount=sum(len(a['controls']) for a in audits),
    preservedAuditorV1Failure=str((first / 'audit-v1-failure.json').relative_to(ROOT)).replace('\\','/'),
    auditorV2Correction='Only incorrect assumption that every owned scenario root was named resources; original V1 source/hash/contract/failure retained. V2 validates owned case boundaries plus exact original neutral byte bindings and path-only projections.',
    productSourceChanged=False, productReleaseRebuilt=False, originalCriteriaOracleAndBudgetsUnchanged=True,
    historicalProjectSdkAdmission=False, publicSdkSupportEstablished=False, historicalMcpAuthoringReexecuted=False,
    StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False)
gap = '2026-10-10: Six more unchanged original animation_draw identities now have selected current-source native passes. First mixed batch4PASS/2FAIL is preserved: mapped-node morph fixture reaches skinned sample counter(0,0) instead of original(35,0), and original authored fixture key data yields identical tick0/30 poses. Fresh independent copies of already-existing skinned morph and MCP-edited authored clip inputs pass both unchanged original cases, without resource/code/oracle/budget/tick edits; original failed variants remain unaccepted, not a general node-counter fix. Authored-without-import, IK, edited machine/layer and edited/mapped skeleton cases pass; currentTS exactly matches6 original skeleton palettes.23 historical body macros retained and latest full six bodies pass.107+23 neutral copies,44 actualNVIDIA/Vulkan contexts,9 independently exact exportedRGBA comparisons,10 evidence checks and72 false-execution/device controls audited. Initial auditorV1 path-name assumption failed; immutableV1 source/contract/failure preserved and V2 corrects only owned scenario-root validation. Original selected70/68PASS/2FAIL,42 without selected execution, current-source28/prior-source42. Default112 ignores, four original closingFAIL, pending owner proposals, deferred second audio output, StudioGPU/RSS/source-host/SDK/full numeric/global qualification and formal33/48 remain unchanged; no Studio memory root cause identified.'
append = dict(gaps=[gap], evidencePointers=['/currentOriginalRustIgnoredExecutions/receipts/19','/currentOriginalRustIgnoredExecutions/receipts/20'], diagnosticPointers=['/currentOriginalRustIgnoredExecutions/receipts/19','/currentOriginalRustIgnoredExecutions/receipts/20'])
before_hashes = {}
for name in documents:
    before_hashes[name] = digest(ROOT / name)
    shutil.copyfile(ROOT / name, out / Path(name).name)
shutil.copyfile(prior_record / 'mirror-inputs.json', out / 'mirror-inputs.json')
verify = (prior_record / 'verify-record.py').read_text(encoding='utf8')
replacements = {
    "port['selectedOriginalIgnoredIdentityCount'] == 64":"port['selectedOriginalIgnoredIdentityCount'] == 70",
    "port['remainingWithoutSelectedCurrentNamedExecution'] == 48":"port['remainingWithoutSelectedCurrentNamedExecution'] == 42",
    "port['passedOriginalIgnoredIdentityCount'] == 62":"port['passedOriginalIgnoredIdentityCount'] == 68",
    "port['currentByteBoundOriginalIgnoredIdentityCount'] == 22":"port['currentByteBoundOriginalIgnoredIdentityCount'] == 28",
    "len(port['receipts']) == 19":"len(port['receipts']) == 21",
    "port['scopedAuditCases'] == 86":"port['scopedAuditCases'] == 96",
    "port['detachedFalseExecutionRejections'] == 528":"port['detachedFalseExecutionRejections'] == 600",
    "port['directOriginalHarnessCaseExecutions'] == 78":"port['directOriginalHarnessCaseExecutions'] == 86",
    "port['scopedNativeTestProcesses'] == 82":"port['scopedNativeTestProcesses'] == 90",
    "port['directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes'] == 76":"port['directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes'] == 84",
    'len(scripts) == 4':'len(scripts) == 8', 'currentByteBoundOriginalIdentities=22':'currentByteBoundOriginalIdentities=28',
    'selectedOriginalIdentities=64':'selectedOriginalIdentities=70', 'latestSelectedNativePassed=62':'latestSelectedNativePassed=68',
    'originalCasesWithNoSelectedNamedExecution=48':'originalCasesWithNoSelectedNamedExecution=42',
    'directOriginalHarnessExecutions=78':'directOriginalHarnessExecutions=86', 'originalEligibleHarnessExecutions=76':'originalEligibleHarnessExecutions=84',
    'totalNativeTestProcesses=82':'totalNativeTestProcesses=90',
}
for old, new in replacements.items():
    assert old in verify, old
    verify = verify.replace(old,new)
check = '''
draw = port['animationDrawSupplement']
assert [c['status'] for c in draw['priorNativeOutcomes']] == ['FAIL','FAIL','PASS','PASS','PASS','PASS']
assert [c['status'] for c in draw['alignedNativeOutcomes']] == ['PASS','PASS']
assert len(draw['latestNativeOutcomes']) == 6 and all(c['status'] == 'PASS' for c in draw['latestNativeOutcomes'])
assert draw['firstByteIdenticalResourceCopies'] == 107 and draw['alignedByteIdenticalResourceCopies'] == 23
assert draw['originalHistoricalTestBodyMacroAssertions'] == 23 and draw['actualHardwareGpuContexts'] == 44
assert draw['scopedAuditCaseCount'] == 10 and draw['detachedControlCount'] == 72
assert len(draw['independentExactRgbaComparisons']) == 9 and all(c['differingRgbaChannels'] == 0 for c in draw['independentExactRgbaComparisons'])
assert draw['nodeMorphVariantQualification'] == 'FAIL_PRESERVED_SKINNED_COUNTER_CASE_NOT_NODE_SAMPLING_ADMISSION'
assert read(ROOT / draw['preservedAuditorV1Failure'])['productRegression'] is False
assert draw['productSourceChanged'] is False and draw['publicSdkSupportEstablished'] is False
assert draw['StudioMemoryLeakRootCause'] == 'UNRESOLVED'
'''
verify = verify.replace("scripts = record['newPythonScripts']", check + "\nscripts = record['newPythonScripts']")
(out / 'verify-record.py').write_text(verify,encoding='utf8')
names = ['prepare-r16-original-animation-draw.py','run-r16-original-animation-draw.py','check-r16-original-animation-draw.py','check-r16-original-animation-draw-v2.py','prepare-r16-original-animation-draw-alignment.py','run-r16-original-animation-draw-alignment.py','check-r16-original-animation-draw-alignment.py']
record = dict(identity='r16-original-player-animation-draw-evidence-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION', documents=documents,
    beforeDocumentHashes=before_hashes, protectedHashes=protected, port=port, acceptanceAppend=append,
    newPythonScripts=['scripts/engine/'+name for name in names]+[str((out / 'verify-record.py').relative_to(ROOT)).replace('\\','/')],
    launcherCorrection=old_record['launcherCorrection'], qualification='NOT_RUN', formalAdmission=False, postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record)
for name in documents[:2]:
    data = read(ROOT / name)
    assert data['currentOriginalRustIgnoredExecutions'] == previous
    assert data['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] == previous
    data['currentOriginalRustIgnoredExecutions'] = port
    data['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] = port
    write(ROOT / name,data)
data = read(ROOT / documents[2])
case = next(c for c in data['cases'] if c['id'] == 'P86-02-C3')
for key, rows in append.items():
    case.setdefault(key,[]).extend(rows)
write(ROOT / documents[2],data)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
for script in ['scripts/engine/reference-r16-original-animation-draw.mjs','scripts/engine/reference-r16-original-animation-draw-alignment.mjs']:
    subprocess.run(['node','--check',script],cwd=ROOT,check=True,timeout=30)
completed = subprocess.run(['python',str(out / 'verify-record.py')],cwd=ROOT,capture_output=True,text=True,encoding='utf8',timeout=60)
(out / 'verification-stdout.txt').write_text(completed.stdout,encoding='utf8')
(out / 'verification-stderr.txt').write_text(completed.stderr,encoding='utf8')
assert completed.returncode == 0, str(out / 'verification-stderr.txt')
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'
write(out / 'record.json',record)
print(json.dumps(dict(record=str(out),status=record['status'],verification=read(out / 'post-write-verification.json'))))
