"""Append role-explicit startup and actual Node Worker task screens only."""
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
role_audit = read(BASE / 'audit-result.json')
tasks_base = Path(sys.argv[2]).resolve()
tasks_spec = read(tasks_base / 'contract.json')
tasks_audit = read(tasks_base / 'audit-result.json')
assert role_audit['status'] == 'PASS_ROLE_EXPLICIT_SYNTHETIC_SCREEN_ONLY'
assert tasks_audit['status'] == 'PASS_NODE_CLI_EIGHT_ORIGINAL_TASK_PARENTS_ONLY'
for a in [role_audit, tasks_audit]:
    assert len(a['cases']) == 5 and all(c['status'] == 'PASS' for c in a['cases'])
    assert len(a['controls']) == 6 and all(c['status'] == 'PASS_REJECTED' for c in a['controls'])
assert role_audit['totalRoundSpaceObservations'] == 896 and role_audit['gameCycles'] == 0
assert tasks_audit['actualTaskParents'] == 8 and tasks_audit['ElectronWorkerWorkloadAdmission'] == 'NOT_RUN'
assert tasks_spec['preflight'] == str(BASE / 'audit-result.json')
hashes = role_audit['hashes'] | tasks_audit['hashes']
for p,h in hashes.items(): assert sha(ROOT / p) == h,p
prior_path = Path(spec['priorRecord'])
prior = read(prior_path)
assert prior['status'] == 'RECORDED_AND_POST_WRITE_VERIFIED'
for p,h in prior['protectedHashes'].items(): assert sha(ROOT / p) == h,p
documents = prior['documents']
original = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']
assert original == prior['unchangedOriginalLedgerPort']
port = dict(identity='r16-current-node-cap4-preflights/1', status='PASS_SYNTHETIC_ROLE_SCREEN_AND_NODE_CLI_TASKS_ONLY',
    roleContract=ref(BASE / 'contract.json'), roleResult=ref(BASE / 'result.json'), roleAudit=ref(BASE / 'audit-result.json'),
    preservedRoleAuditFailure=ref(BASE / 'audit-v1-newline-failure.json'),
    taskContract=ref(tasks_base / 'contract.json'), taskResult=ref(tasks_base / 'result.json'), taskAudit=ref(tasks_base / 'audit-result.json'),
    priorCap8Failure=ref(spec['priorFailedCap8']), syntheticParents=2, syntheticWorkerExecutions=10, blankRenderers=2,
    totalRoundSpaceObservations=896, currentWorkerConfigurationCases=5,
    mainMaximumNewSpaceBytes=[16777216,8388608], nativeWorkerMaximumNewSpaceBytes=[8388608,8388608],
    rendererMaximumNewSpaceBytes=[16777216,16777216], otherWorkerDifferences=role_audit['differences'], mainOnlyClaim=False,
    actualNodeCliTaskParents=8, actualNodeCliTaskModePairs=4, NodeVersions=tasks_audit['NodeVersions'],
    actualTaskCoverage=tasks_audit['rows'], sdkCasesPerNodeMode=79, sdkTaskScope=tasks_audit['SDKScope'],
    compilerScratchPostRunAvailability=tasks_audit['compilerScratchPostRunAvailability'],
    ElectronWorkerWorkloadAdmission='NOT_RUN', actualElectronWorkerHeapSizing='NOT_RUN', realWorkbenchCycles=0,
    sourceAndArtifactBindings=len(hashes), auditCases=10, rejectedCorruptions=12,
    productSourceChanged=False, productConfigurationAdopted=False, nativeOriginalTestsExecuted=0,
    originalSelectedRustLedgerChanged=False, originalOraclesTolerancesAndBudgetsChanged=False,
    StudioMemoryLeakRootCause='UNRESOLVED', qualification='NOT_RUN', formalAdmission=False,
    next='One source-current actual Electron Workbench functional prefix with unchanged original workload/retirements must precede any memory experiment. Other Worker task smoke is NodeCLI only; actual Electron SDK/model/completion/lock throughput remains unqualified.',
    scope='cap4 startup switch is removed before renderer initialization. Synthetic Main16->8MiB/nativeresourceLimitedWorker8->8MiB/renderer16->16MiB; four other configurations16->8MiB. Actual eight source NodeCLI parents pass original model/cancel/reopen,completion/linked-history/replacement/disposal,Windows-lock/crash and SDK declaration/type/metadata assertions. Not a main-only intervention,default product policy,RSS or whole SDK/human-MCP admission.')
text = ('2026-10-11: New source-explicit cap4 screen differs from historical renderer-inclusive cap4 and rejected cap8. '
        'Two terminal Electron parents,ten synthetic Workers,two blank renderers retain all896round-space samples. '
        'Main16->8MiB,native8MiB-limitedWorker8->8MiB,renderer16->16MiB afterswitchremoval; four other source configurations16->8MiB,so no main-only claim. '
        'Actual default/cap4 NodeCLI pairs of original model-worker,completion-refresh and Windows workspace-lock scripts remain byte-identical and all original assertions pass;actual SDK host returns79cases/20invalid-type examples in each mode. '
        'ADR0028 explicitly allows game-project2..8 as same-SDK content versions;these are not historicalSDK fallback. Current project10 already has separate R16 public-audio2/template scenario coverage;this worker smoke does not establish completeSDK runtime/human-MCP admission. '
        'Host removes four owned compiler scratch inputs after original hash checks;post-run availability is explicit. '
        'Ten independent auditcases/12corruptionrejections pass;newline-only reversal auditfailure retained,zero actor retries. '
        'No product flag or memory qualification adopted. Current actualElectron Workbench/cold-worker workload checks must precede a new mechanism cohort;not another unchanged long replay. '
        'Formal33/48,native112/109/3/37 and140selectedRustprocesses,original4closingFAIL,16MiB steadybudget,physical-outputdeferral andpendingapproval unchanged.')
append = dict(gaps=[text], evidencePointers=['/currentNodeCap4Preflights/roleAudit/receipt','/currentNodeCap4Preflights/taskAudit/receipt'],
    diagnosticPointers=['/currentNodeCap4Preflights/roleResult/receipt','/currentNodeCap4Preflights/taskResult/receipt'])
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))
before = {}
for p in documents:
    before[p] = sha(ROOT / p)
    shutil.copyfile(ROOT / p, out / Path(p).name)
shutil.copyfile(prior_path.parent / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-node-cap4-preflights-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION',
              documents=documents, beforeDocumentHashes=before, protectedHashes=copy.deepcopy(prior['protectedHashes']),
              port=port, acceptanceAppend=append, unchangedOriginalLedgerPort=original,
              priorRecord=str(prior_path), qualification='NOT_RUN', formalAdmission=False)
write(out / 'record.json', record)
for p in documents[:2]:
    d = read(ROOT / p)
    assert 'currentNodeCap4Preflights' not in d
    d['currentNodeCap4Preflights'] = port
    d['currentR16ClosingAssembly']['nodeCap4Preflights'] = port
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
    assert after.pop('currentNodeCap4Preflights') == after['currentR16ClosingAssembly'].pop('nodeCap4Preflights') == port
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
for p, h in hashes.items():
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
verification = dict(status='PASS_RECORDED_CAP4_PREFLIGHT_SCOPES_ONLY', mirrors=27,
                    artifactBindings=len(hashes), protectedPaths=len(prior['protectedHashes']),
                    syntheticParents=2, syntheticRoundSpaceObservations=896, actualNodeCliTaskParents=8, realWorkbenchCycles=0,
                    formalProgress=33, originalLedgerChanged=False, productChanged=False,
                    qualification='NOT_RUN', formalAdmission=False)
write(out / 'post-write-verification.json', verification)
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'
write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=verification)))
