"""Append selected cursor-option evidence; preserve all formal obligations."""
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
assert audit['status'] == 'PASS_SCOPED_ACTUAL100_AUDIO_CURSOR_NUMERIC_BUDGETS'
assert len(audit['cases']) == 5 and all(c['status'] == 'PASS' for c in audit['cases'])
assert len(audit['controls']) == 12 and all(c['status'] == 'PASS_REJECTED' for c in audit['controls'])
assert audit['exactSelectedFrameQueryPairs'] == 3600 and audit['enabledObservedAudioPairs'] == 96
assert audit['disabledCursorOwnership'] == 'NOT_RUN' and audit['allCounterOptionNumericNeutrality'] == 'INCOMPLETE'
for p, h in audit['hashes'].items():
    assert sha(ROOT / p) == h, p
prior_path = Path(spec['priorRecord'])
prior = read(prior_path)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
for p, h in prior['protectedHashes'].items():
    assert sha(ROOT / p) == h, p
documents = prior['documents']
original = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']
assert original == prior['unchangedOriginalLedgerPort']
maxima = {k:max(r['values'][k] for r in audit['windows']) for k in audit['windows'][0]['values']}
port = dict(identity='r16-current-Player-audio-cursor-numeric100/1', status=audit['status'],
            contract=ref(BASE / 'contract.json'), method=ref(BASE / 'method.json'),
            methodPreflight=ref(BASE / 'method-preflight.json'), audit=ref(BASE / 'audit-result.json'),
            collection=ref(audit['collector']), terminal=ref(BASE / 'collection-terminal.json'),
            preservedMethodFailure=ref(spec['preservedPreflightFailure']), preservedRunnerFailure=ref(Path(spec['preservedRunnerFailure'])),
            actualDpi=96, actualScale=1, windows=6, pairs=3,
            totalPresented=audit['totalPresented'], totalSampledPresentations=7920,
            exactSelectedFrameQueryPairs=3600, originalSelectedSampledWindow=[121,720],
            enabledObservedAudioPairs=96, disabledCursorOwnership='NOT_RUN',
            numericMetrics=maxima, pairedValues=audit['pairs'], sourceAliases=audit['sourceAliases'],
            sourceScope=spec['sourceScope'], originalAssertions=spec['originalAssertions'],
            counterOff='--native-audio-cursor-trace absent; no cursor report',
            counterOn='--native-audio-cursor-trace present; all original32starts/32stops/live-set assertions pass',
            uiWorkEnvironment='ABSENT_BOTH_ARMS', commonFrameAndInputInstrumentationStillEnabled=True,
            placement='Unique existing96DPI monitor. Owned suspended Native PID/birth validated before resume;SW_SHOWNOACTIVATE. No OS setting or active-client change.',
            auditCases=5, rejectedCorruptions=12, sourceAndArtifactBindings=len(audit['hashes']),
            qualification='NOT_RUN', actual200CursorNumeric='NOT_RUN', prior150Numeric='PASS_SCOPED_SEPARATE_EVIDENCE',
            allCounterOptionNumericNeutrality='INCOMPLETE', StudioGpuQualification='NOT_RUN',
            StudioMemoryLeakRootCause='UNRESOLVED', causalZeroOverheadClaim=False,
            productSourceChanged=False, originalSelectedRustLedgerChanged=False,
            originalOraclesTolerancesAndBudgetsChanged=False, limits=spec['limits'], formalAdmission=False)
text = ('2026-10-11: Missing selected audio-cursor recorder numeric switch now measured at actual96DPI/100%: '
        'three sequential off/on pairs,six terminal unchanged Release windows,7920sampled presentations/3600fixed600-window GPUquery pairs/30original OSbrackets. '
        'All five original numerical budgets independently recomputed and pass in every arm;maxima '+json.dumps(maxima,separators=(',',':'))+'. '
        'UI work absentboth;native-window andframe profiling remainenabled. Enabledarms preserve all original32start/32stop/live-set assertions:96pairs total. Disabled cursor report absent;disabled ownership/endpoint identity not inferred. '
        'Explicit five current-versus-frozen-build source aliases preserve two diagnostic Rust preimages and three TS-only optimizations;not a fresh current-source Releasebuild. '
        'Five auditcases/12rejectioncontrols pass. Existing150% six-window proof and its pre-actor/rejection-driver failures remain separate and are not rerun. '
        'Actual200 cursor budgets,frame-profiler-off andcomplete observation neutrality stillunmeasured;StudioGPU/RSS/rootcause unresolved. '
        'Formal33/48,native112/109/3/37 and140selected-testprocesses,original4closingFAIL,16MiB steadybudget,physical-outputdeferral andpendingapproval unchanged.')
append = dict(gaps=[text], evidencePointers=['/currentPlayerAudioCursorNumeric100/audit/receipt'],
              diagnosticPointers=['/currentPlayerAudioCursorNumeric100/collection/receipt'])
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))
before = {}
for p in documents:
    before[p] = sha(ROOT / p)
    shutil.copyfile(ROOT / p, out / Path(p).name)
shutil.copyfile(prior_path.parent / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-audio-cursor-numeric100-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION',
              documents=documents, beforeDocumentHashes=before, protectedHashes=copy.deepcopy(prior['protectedHashes']),
              port=port, acceptanceAppend=append, unchangedOriginalLedgerPort=original,
              priorRecord=str(prior_path), qualification='NOT_RUN', formalAdmission=False)
write(out / 'record.json', record)
for p in documents[:2]:
    d = read(ROOT / p)
    assert 'currentPlayerAudioCursorNumeric100' not in d
    d['currentPlayerAudioCursorNumeric100'] = port
    d['currentR16ClosingAssembly']['playerAudioCursorNumeric100'] = port
    write(ROOT / p, d)
d = read(ROOT / documents[2])
case = next(c for c in d['cases'] if c['id'] == 'P86-02-C2')
for k, v in append.items():
    case.setdefault(k, []).extend(v)
write(ROOT / documents[2], d)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
for p in documents[:2]:
    after = read(ROOT / p)
    assert after['currentOriginalRustIgnoredExecutions'] == after['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] == original
    assert after.pop('currentPlayerAudioCursorNumeric100') == after['currentR16ClosingAssembly'].pop('playerAudioCursorNumeric100') == port
    assert after == read(out / Path(p).name), p
old, new = read(out / Path(documents[2]).name), read(ROOT / documents[2])
old_case = next(c for c in old['cases'] if c['id'] == 'P86-02-C2')
new_case = next(c for c in new['cases'] if c['id'] == 'P86-02-C2')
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
verification = dict(status='PASS_RECORDED_SELECTED_AUDIO_CURSOR_NUMERIC100_ONLY', mirrors=27,
                    artifactBindings=len(audit['hashes']), protectedPaths=len(prior['protectedHashes']),
                    numericWindows=6, frameQueryPairs=3600, observedAudioPairs=96,
                    formalProgress=33, originalLedgerChanged=False, productChanged=False,
                    qualification='NOT_RUN', formalAdmission=False)
write(out / 'post-write-verification.json', verification)
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'
write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=verification)))
