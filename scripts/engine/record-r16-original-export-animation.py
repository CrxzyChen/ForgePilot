"""Record the final five selected original identities without promoting acceptance."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-original-export-animation'
BASE.mkdir(exist_ok=True)
prior = ROOT / 'artifacts/engine-functional/r16-original-resource-scenes/record-u93ax9ze'
exports = ROOT / 'artifacts/engine-functional/r16-original-export-projects/prepared-wqp2symq'
animation = ROOT / 'artifacts/engine-functional/r16-original-animation-projection/prepared-7ph7lj4z'
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE))
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
relative = lambda p: str(Path(p).relative_to(ROOT)).replace('\\', '/')


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


old = read(prior / 'record.json'); documents = old['documents']
previous = read(ROOT / documents[0])['currentOriginalRustIgnoredExecutions']
assert previous == old['port'] and previous['identity'] == 'r16-current-original-rust-ignored-executions/25'
protected = copy.deepcopy(old['protectedHashes'])
for p, h in protected.items():
    assert digest(ROOT / p) == h, p

export_raw = read(exports / 'audit-result.json')
animation_audit = read(animation / 'audit-result-v2.json')
assert export_raw['status'] == 'PASS_ORIGINAL_SCENE_SAVE_RESOURCE_UI_EXPORT_EVIDENCE_ONLY'
assert animation_audit['status'] == 'PASS_ORIGINAL_CURRENT_ANIMATION_CLOCK_FRAME_PARITY_EVIDENCE_ONLY'
for audit, count, controls in [(export_raw, 5, 39), (animation_audit, 1, 14)]:
    assert len(audit['nativeOutcomes']) == count and len(audit['cases']) == 5 and len(audit['controls']) == controls
    assert all(c['status'] == 'PASS' and c['exitCode'] == 0 for c in audit['nativeOutcomes'])
    for p, h in audit['hashes'].items():
        assert digest(p) == h, p

failure_path = ROOT / 'artifacts/engine-functional/r16-original-export-projects/prepared-uon7eidk/preparation-failure.json'
failure = read(failure_path)
assert failure['nativeProcesses'] == failure['originalNativeTestExecutions'] == failure['auditExecutions'] == 0
export_path = exports / 'audit-result-port.json'; assert not export_path.exists()
export_audit = copy.deepcopy(export_raw)
export_audit['projectionOfImmutableAudit'] = str(exports / 'audit-result.json')
export_audit['projectionNativeReruns'] = 0
export_audit['preservedPreparationFailure'] = str(failure_path)
export_audit['hashes'][str(exports / 'audit-result.json')] = digest(exports / 'audit-result.json')
export_audit['hashes'][str(failure_path)] = digest(failure_path)
for key in ['originalProducer', 'correctedProducer', 'originalAuditor', 'correctedAuditor', 'originalPreparationScript', 'correctedPreparationScript', 'originalContract', 'stderr', 'originalFixtureFactory']:
    assert digest(failure[key]) == failure[key + 'Sha256']
    export_audit['hashes'][failure[key]] = failure[key + 'Sha256']
write(export_path, export_audit)

port = copy.deepcopy(previous)
port['priorIdentity'], port['priorStatus'] = port['identity'], port['status']
port['identity'] = 'r16-current-original-rust-ignored-executions/26'
port['status'] = 'ALL_ONE_HUNDRED_TWELVE_ORIGINAL_LEDGER_IDENTITIES_SELECTED_ONE_HUNDRED_NINE_PASS_THREE_FAIL_THIRTY_SEVEN_CURRENT_SOURCE_IDENTITIES'
for root, audit_path, names in [
    (exports, export_path, ['contract.json', 'audit-contract.json', 'audit-contract-v2.json', 'producer-contract.json']),
    (animation, animation / 'audit-result-v2.json', ['contract.json', 'audit-contract.json', 'audit-contract-v2.json', 'producer-contract.json']),
]:
    receipt = relative(audit_path); port['receipts'].append(receipt); port['receiptSha256'][receipt] = digest(audit_path)
    port['contracts'].extend(relative(root / name) for name in names)
outcomes = export_audit['nativeOutcomes'] + animation_audit['nativeOutcomes']
selected = [dict(target='player', name=name) for name in dict.fromkeys(c['id'] for c in outcomes)]
assert len(selected) == 5 and all(c not in port['selectedOriginalIgnoredIdentities'] for c in selected)
port['selectedOriginalIgnoredIdentities'].extend(selected)
for key in ['selectedOriginalIgnoredIdentityCount', 'passedOriginalIgnoredIdentityCount', 'currentByteBoundOriginalIgnoredIdentityCount']:
    port[key] += 5
for key in ['directOriginalHarnessCaseExecutions', 'directOriginalHarnessExecutionsEligibleForScopedOriginalOutcomes', 'scopedNativeTestProcesses']:
    port[key] += 6
port['remainingWithoutSelectedCurrentNamedExecution'] -= 5
port['scopedAuditCases'] += 10; port['detachedFalseExecutionRejections'] += 53
port['sourceEpoch'] += (' Final five original ledger identities selected on the same current1682-input Debugopt3 binary, six terminal processes PASS. '
                        'All112 identities now have a selected named outcome:109PASS/3FAIL,37current-byte-bound/75explicit prior-source. '
                        '133direct/4nested/2default=139scopednative,131eligible/2diagnostic; three runtime fixture producer actors are excluded. '
                        'No whole-current-source/default-suite/Release/StudioGPU/RSS/two-host/formal qualification.')
scope = ('Four fresh sole Game SDK2.0.0-preview.10 exports pass unchanged scene switch, cross-process save writer/reader, '
         '100scene-resource commits and ordinary UI bundle original tests:five terminal processes,52historical body macros, '
         'full stored state and three continuation frames exact,256x256 saved RGBA exact/1567blue pixels,1596final green pixels. '
         'Resource shared allocation/cancel/discard/unknown-scene guards and complete-owned budget helper preserved:392asset+296instance=688owned bytes, '
         '392reject/688exactallow/one extra byte reject/release0;logical payload,not physical VRAM. '
         'UI expected Chinese text and nested scene hash rejection branches executed; raw UI state/window/input NOT_RUN. '
         'Three additional current SDK animation projects1/4/8parts have three real current runtime20tick reference actors, '
         'tick5save/load,pause/resume/seek/speed and original converted-object deltas. One unchanged native original20steps/project passes '
         '1e-12payload comparison,12exact320x240 source/Player RGBA pairs,38400paused-left-half pixels and687motion pixels/project. '
         'Four original animation body macros retained;24real defaultNVIDIA/Vulkan frame contexts plus4export contexts. '
         'Seven fresh projects total; no historical project/SDK copied or admitted,only addressed neutral asset/initial-state bytes. '
         'Ten evidence cases/53controls. Zero-native export preparation failure retained; animation auditv1 incorrectly required nullPID '
         'after close,corrected auditv2 checks existing retained PID equality and independently asserted ESRCHabsence,original receipt unchanged/no native rerun. '
         'Default112 ignores,three selected failures,four formal closingFAIL,StudioGPU/RSS/full-options/second-output/Release/two-host/formal remain unaccepted.')
port['scope'] += ' ' + scope


def supplement(audit, root, receipt, new_ids):
    contract = read(root / 'contract.json'); binding = read(contract['testBuildBinding'])
    values = {k: copy.deepcopy(v) for k, v in audit.items() if k not in ['identity', 'hashes', 'cases', 'controls', 'projectionOfImmutableAudit', 'projectionNativeReruns']}
    values.update(identity='r16-current-original-' + ('export-projects' if new_ids == 4 else 'animation-projection') + '-supplement/1',
                  receipt=relative(receipt), nativeReceipt=relative(root / 'result.json'), currentTestBuildBinding=contract['testBuildBinding'],
                  currentExecutableSha256=binding['sha256'], currentSourceInputCount=1682, compilerProfile=binding['compilerProfile'], buildProfile='debug',
                  newCurrentByteBoundSelectedOriginalIdentities=new_ids, currentByteBoundSelectedOriginalIdentities=37,
                  priorSourceEpochOriginalIdentities=75, nativeProcessCount=len(audit['nativeOutcomes']), producer=relative(Path(contract['producer'])),
                  installedSdkTemplateVersion='2.0.0-preview.10', historicalProjectCopied=False, currentCompilerAdmissionObserved=True,
                  sourceTestIdentitiesRetained=677, sourceMacroAssertionsRetained=4234, scopedAuditCaseCount=5,
                  detachedControlCount=len(audit['controls']), additionalNativeExecutions=0, productRebuilt=False, productReleaseRebuilt=False,
                  originalCriteriaOracleAndBudgetsUnchanged=True, default112IgnoresUnchanged=True, StudioMemoryLeakRootCause='UNRESOLVED')
    return values


port['exportProjectSupplement'] = supplement(export_audit, exports, export_path, 4)
port['exportProjectSupplement'].update(immutableRawAudit=relative(exports / 'audit-result.json'), preservedPreparationFailure=str(failure_path),
                                       preservedPreparationFailureSha256=digest(failure_path), preparationFailureOriginalNativeProcesses=0)
port['animationProjectionSupplement'] = supplement(animation_audit, animation, animation / 'audit-result-v2.json', 1)
port['animationProjectionSupplement'].update(preservedAuditFailure=str(animation / 'audit-v1-failure.json'),
                                            preservedAuditFailureSha256=digest(animation / 'audit-v1-failure.json'), runtimeFixtureProducerActorCount=3,
                                            fixtureProducerActorsExcludedFromOriginalNativeProcessCount=True)
append = dict(gaps=['2026-10-10: ' + scope + ' Selected112/109PASS/3FAIL,0without selected execution,current37/prior75;formal33of48 unchanged.'],
              evidencePointers=['/currentOriginalRustIgnoredExecutions/receipts/30', '/currentOriginalRustIgnoredExecutions/receipts/31'],
              diagnosticPointers=['/currentOriginalRustIgnoredExecutions/receipts/30', '/currentOriginalRustIgnoredExecutions/receipts/31'])
before = {}
for name in documents:
    before[name] = digest(ROOT / name); shutil.copyfile(ROOT / name, out / Path(name).name)
shutil.copyfile(prior / 'mirror-inputs.json', out / 'mirror-inputs.json')
record = dict(identity='r16-original-export-animation-evidence-record/1', status='PREPARED_FOR_WRITE_AND_VERIFICATION', documents=documents,
              beforeDocumentHashes=before, protectedHashes=protected, port=port, acceptanceAppend=append, priorRecord=str(prior / 'record.json'),
              qualification='NOT_RUN', formalAdmission=False, postWriteVerification=str(out / 'post-write-verification.json'))
write(out / 'record.json', record)
shutil.copyfile(ROOT / 'scripts/engine/verify-r16-original-export-animation-record.py', out / 'verify-record.py')
for name in documents[:2]:
    data = read(ROOT / name); assert data['currentOriginalRustIgnoredExecutions'] == previous
    data['currentOriginalRustIgnoredExecutions'] = port; data['currentR16ClosingAssembly']['originalRustIgnoredExecutionSupplement'] = port
    write(ROOT / name, data)
data = read(ROOT / documents[2]); case = next(c for c in data['cases'] if c['id'] == 'P86-02-C3')
for key, rows in append.items():
    case.setdefault(key, []).extend(rows)
write(ROOT / documents[2], data)
subprocess.run(['node', 'scripts/sync-engine-board-docs.ts'], cwd=ROOT, check=True, timeout=30)
completed = subprocess.run(['python', str(out / 'verify-record.py')], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=60)
(out / 'verification-stdout.txt').write_text(completed.stdout, encoding='utf8')
(out / 'verification-stderr.txt').write_text(completed.stderr, encoding='utf8')
assert completed.returncode == 0, str(out / 'verification-stderr.txt')
record['status'] = 'RECORDED_AND_POST_WRITE_VERIFIED'; write(out / 'record.json', record)
print(json.dumps(dict(root=str(out), status=record['status'], verification=read(out / 'post-write-verification.json'))))
