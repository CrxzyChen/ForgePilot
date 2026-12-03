"""Append current-source private Release and SDK window proof; preserve formal obligations."""
import copy, hashlib, json, shutil, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def write(p, value):
    Path(p).write_bytes((json.dumps(value, ensure_ascii=False, indent=2)+'\n').encode('utf8'))

def ref(p):
    return dict(receipt=str(Path(p).relative_to(ROOT)).replace('\\','/'), receiptSha256=sha(p))

spec = read(BASE / 'contract.json')
audit = read(BASE / 'audit-result.json')
assert audit['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_AND_ONE_ORIGINAL_SDK_WINDOW'
assert len(audit['cases']) == 5 and all(c['status'] == 'PASS' for c in audit['cases'])
assert len(audit['controls']) == 11 and all(c['status'] == 'PASS_REJECTED' for c in audit['controls'])
assert audit['exactSelectedFrameQueryPairs'] == 600 and audit['observedAudioPairs'] == 32
assert audit['nativeWindows'] == 1 and audit['currentSourceAliases'] == [] and audit['allCounterOptionNumericNeutrality'] == 'INCOMPLETE'
for p, h in audit['hashes'].items():
    assert sha(ROOT / p) == h, p
build_root = BASE.parent
build_spec = read(build_root / 'contract.json')
binding = read(build_root / 'build-binding.json')
prior_path = Path(build_spec['priorRecord'])
prior = read(prior_path)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
for p, h in prior['protectedHashes'].items():
    assert sha(ROOT / p) == h, p
documents = prior['documents']
original = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']
assert original == prior['unchangedOriginalLedgerPort']
maxima = audit['values']
port = dict(identity='r16-current-private-release-source-admission/1', status=audit['status'],
            buildContract=ref(build_root / 'contract.json'), buildBinding=ref(build_root / 'build-binding.json'),
            buildOutcome=ref(build_root / 'build-outcome.json'), buildCompilerMessages=ref(build_root / 'cargo.jsonl'),
            executable=ref(binding['executable']), executableSha256=binding['executableSha256'],
            contract=ref(BASE / 'contract.json'), method=ref(BASE / 'method.json'),
            methodPreflight=ref(BASE / 'method-preflight.json'), audit=ref(BASE / 'audit-result.json'),
            collection=ref(audit['collector']), terminal=ref(BASE / 'collection-terminal.json'),
            actualInstalledSdk=ref(audit['installedSdkReceipt']), installedSdkContract=audit['installedSdkContract'],
            preservedPreparationFailure=ref(spec['preservedPreparationFailure']),
            preservedAuditFailure=ref(BASE / 'audit-v1-path-failure.json'),
            currentBuildSourceInputs=1934, compilerArtifacts=277, compilerProfile=binding['compilerProfile'],
            sourceAliases=[], actualDpi=96, actualScale=1, windows=1,
            totalPresented=audit['totalPresented'], totalSampledPresentations=1320,
            exactSelectedFrameQueryPairs=600, originalSelectedSampledWindow=[121,720], observedAudioPairs=32,
            numericMetrics=maxima, originalBudgets=audit['originalBudgets'], originalAssertions=spec['originalAssertions'],
            uiWorkEnvironment='ABSENT', audioCursorRecorder='ENABLED', commonFrameAndInputInstrumentationStillEnabled=True,
            placement='Unique existing96DPI monitor. Owned suspended Native PID/birth validated before resume;SW_SHOWNOACTIVATE.',
            auditCases=5, rejectedCorruptions=11, sourceAndArtifactBindings=len(audit['hashes']),
            nativeOriginalTestsExecuted=0, historicalReleaseAliasMatricesAutomaticallyRevalidated=False,
            qualification='NOT_RUN', actual200CursorNumeric='NOT_RUN', allCounterOptionNumericNeutrality='INCOMPLETE',
            StudioGpuQualification='NOT_RUN', StudioMemoryLeakRootCause='UNRESOLVED', causalZeroOverheadClaim=False,
            productSourceChanged=False, canonicalReleaseBinaryChanged=False, originalSelectedRustLedgerChanged=False,
            originalOraclesTolerancesAndBudgetsChanged=False, limits=spec['scope'], formalAdmission=False)
text = ('2026-10-11: Current source built once using unchanged opt3 non-test Release profile,locked offline dependencies and an empty private Cargo target. '
        '1934inputs are byte-bound before/after compilation;277freshly compiled artifacts include the sole declared Player executable. Canonical Release and runtime binaries remain untouched. '
        'One original neutral SDK window actually runs the new executable at96DPI:installed project game-project/10,GameSDK2.0.0-preview.10,native-player/15,200UIitems/20retainedrows/32voices/4clips. '
        'All1320sampledframes,exact600selected GPUquerypairs,five OSbrackets,32start/32stop/live-set and Native identity/retirement assertions pass. Original five budgets independently recompute to '+json.dumps(maxima,separators=(',',':'))+'. '
        'Five auditcases/11rejectioncontrols pass;static preparation path failure and auditor fixture-directory failure are preserved,zero Native retries. '
        'No source aliases are used in this new build/window. Historical100/150 recorder matrices stay separately bound to their original executable and are not automatically promoted to the new binary. '
        'This proves one current-source ordinary Release SDK slice only;wholeRust,allDPI/three-repetition/full visual/performance/counter-neutrality/StudioGPU/RSS qualifications remain pending. '
        'Formal33/48,native112/109/3/37 and140selected-testprocesses,original4closingFAIL,16MiB steadybudget,physical-outputdeferral andpendingapproval unchanged.')
append = dict(gaps=[text], evidencePointers=['/currentPrivateReleaseSourceAdmission/audit/receipt'],
              diagnosticPointers=['/currentPrivateReleaseSourceAdmission/collection/receipt'])
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))
before = {}
for p in documents:
    before[p] = sha(ROOT / p)
    shutil.copyfile(ROOT / p, out / Path(p).name)
shutil.copyfile(prior_path.parent / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-current-private-release-source-admission-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION',
              documents=documents, beforeDocumentHashes=before, protectedHashes=copy.deepcopy(prior['protectedHashes']),
              port=port, acceptanceAppend=append, unchangedOriginalLedgerPort=original,
              priorRecord=str(prior_path), qualification='NOT_RUN', formalAdmission=False)
write(out / 'record.json', record)
for p in documents[:2]:
    d = read(ROOT / p)
    assert 'currentPrivateReleaseSourceAdmission' not in d
    d['currentPrivateReleaseSourceAdmission'] = port
    d['currentR16ClosingAssembly']['privateReleaseSourceAdmission'] = port
    write(ROOT / p, d)
d = read(ROOT / documents[2])
case = next(c for c in d['cases'] if c['id'] == 'P86-02-C1')
for k, v in append.items():
    case.setdefault(k, []).extend(v)
write(ROOT / documents[2], d)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
for p in documents[:2]:
    after = read(ROOT / p)
    assert after['currentOriginalRustIgnoredExecutions'] == after['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] == original
    assert after.pop('currentPrivateReleaseSourceAdmission') == after['currentR16ClosingAssembly'].pop('privateReleaseSourceAdmission') == port
    assert after == read(out / Path(p).name), p
old, new = read(out / Path(documents[2]).name), read(ROOT / documents[2])
old_case = next(c for c in old['cases'] if c['id'] == 'P86-02-C1')
new_case = next(c for c in new['cases'] if c['id'] == 'P86-02-C1')
for k, v in append.items():
    assert new_case[k] == old_case.get(k, []) + v
    if k in old_case:
        new_case[k] = copy.deepcopy(old_case[k])
    else:
        new_case.pop(k)
assert old == new
mirrors = read(out / 'mirror-inputs.json')
assert len(mirrors) == 27
for p in mirrors:
    assert (ROOT / p).read_bytes() == (ROOT / 'public/engine-functional' / p).read_bytes(), p
for p, h in prior['protectedHashes'].items():
    assert sha(ROOT / p) == h, p
for p, h in audit['hashes'].items():
    assert sha(ROOT / p) == h, p
for value in port.values():
    if isinstance(value, dict) and 'receipt' in value:
        assert sha(ROOT / value['receipt']) == value['receiptSha256']
assert original['identity'] == 'r16-current-original-rust-ignored-executions/27'
assert original['selectedOriginalIgnoredIdentityCount'] == 112 and original['passedOriginalIgnoredIdentityCount'] == 109 and len(original['failedOriginalIgnoredIdentities']) == 3
assert original['currentByteBoundOriginalIgnoredIdentityCount'] == 37 and original['scopedNativeTestProcesses'] == 140
assert original['physicalSecondOutput'] == 'DEFERRED_NOT_RUN'
assert read(ROOT / 'docs/testing/R17-CONSTRUCTION-WORK-ORDER-PROPOSAL.json')['ownerApproval'] is None
assert read(ROOT / 'artifacts/engine-functional/r16-original-player-cache-residency/prepared-yg7lx007/budget-measurement-proposal.json')['ownerApproval'] is None
verification = dict(status='PASS_RECORDED_CURRENT_PRIVATE_RELEASE_AND_ONE_SDK_WINDOW_ONLY', mirrors=27,
                    artifactBindings=len(audit['hashes']), protectedPaths=len(prior['protectedHashes']),
                    currentSourceReleaseBuild=True, ordinarySdkWindows=1, frameQueryPairs=600, observedAudioPairs=32,
                    formalProgress=33, originalLedgerChanged=False, productChanged=False,
                    qualification='NOT_RUN', formalAdmission=False)
write(out / 'post-write-verification.json', verification)
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'
write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=verification)))
