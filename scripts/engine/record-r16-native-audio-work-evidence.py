"""Append source-bound native measurements without promoting formal cases."""
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
bindings = {}


def sha(path):
    path = (ROOT / path).resolve()
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    path = (ROOT / path).resolve()
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


def current(path):
    value = read(path)
    assert not value.get('changedInputs') and not value.get('skips')
    for field in ['hashes', 'artifactHashes']:
        for item, expected in value.get(field, {}).items():
            assert sha(item) == expected, item
            bindings[str((ROOT / item).resolve())] = expected
    return value


def write(path, value):
    (ROOT / path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def main():
    audit_path = Path(sys.argv[1]).resolve()
    audit = current(audit_path)
    assert audit['identity'] == 'r16-native-ordinary-audio-work-audit/2'
    baseline = current(audit['previousMethodFailure'])
    assert baseline['status'] == 'FAIL' and len(baseline['failures']) == 2
    work_case = next(c for c in audit['cases'] if c['id'] == 'actual-ordinary-work-and-retired-mixer-sources')
    assert work_case['status'] == 'PASS', 'Record complete v2 work only after the observed work/retirement assertions pass'
    work = work_case['details']
    case_ids = {c['id']: c['status'] for c in audit['cases']}
    assert case_ids['actual-native-port-terminal-owner-and-pcm'] == 'PASS'
    assert case_ids['nine-corrupted-full-work-evidence-rejections'] == 'PASS'
    assert case_ids['same-ordinary-executable-and-endpoint-only-new-flag-differs'] == 'PASS'
    paths = ['docs/design/R16-IMPLEMENTATION-STATUS.json', 'docs/testing/R16-REMAINING-ACCEPTANCE.json',
             'docs/testing/ENGINE-FUNCTIONAL-SOURCE-CURRENCY.json', 'docs/rounds/ROUND-16-GAME-UI-AUDIO.md',
             'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
    plan_path, board_path = 'docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'lib/roadmap.ts'
    plan_sha, board_sha = sha(plan_path), sha(board_path)
    plan = read(plan_path)
    assert plan['accepted'] == 33
    task = next(t for r in plan['rounds'] for t in r['tasks'] if t['id'] == 'P85-02')
    assert task['status'] == 'ACTIVE' and not task['evidence'] and all(c['status'] == 'NOT_RUN' for c in task['cases'])
    status, ready, currency = map(read, paths[:3])
    ui = current(status['approvedP85UiAcceptance']['formalReceipt'])
    assert ui['status'] == 'PASS' and [c['status'] for c in ui['cases']] == ['PASS'] * 4
    formal_path = 'artifacts/engine-functional/R16/P85-02/run-_ex190a_/result.json'
    formal = current(formal_path)
    assert formal['status'] == 'FAIL' and [c['status'] for c in formal['cases']] == ['PASS', 'PASS', 'FAIL', 'FAIL']
    assert formal['admissionValidationError'] is None and len(formal['failures']) == 2
    candidate = status['currentP85AudioScheduledCandidate']
    assert candidate['ownerDecision'] == 'PENDING' and not candidate['rootProductChanged']
    proposal = read(candidate['proposal'])
    assert proposal['status'] == 'OWNER_DECISION_PENDING'
    contract = read(candidate['contract'])
    for item, expected in contract['frozenSources'].items():
        assert sha(item) == expected, item
    out = Path(tempfile.mkdtemp(prefix='current-native-', dir=ROOT / 'artifacts/engine-functional/r16-native-audio-work'))
    snapshots = {}
    for index, path in enumerate(paths):
        snapshot = out / ('before-' + str(index) + Path(path).suffix)
        snapshot.write_bytes((ROOT / path).read_bytes())
        snapshots[path] = dict(path=str(snapshot), sha256=sha(snapshot))
    key = 'currentP85NativeOrdinaryAudioWork'
    assert key not in status and key not in currency
    groups = []
    for group in audit['groups']:
        groups.append(dict(name=group['name'], capture=group['capture'], raw=group['raw'],
                           originalSignal=group['signal'], originalSignalStatuses=[c['status'] for c in group['signalCases']],
                           originalSignalCasesNotRun=group['originalSignalCasesNotRun'],
                           originalClock=group['clock'], originalClockStatuses=[c['status'] for c in group['clockCases']]))
    progress = '33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN'
    entry = dict(status='ACTUAL_ORDINARY_NATIVE_WORK_OBSERVED_FORMAL_CASE_INCOMPLETE',
                 contract='docs/testing/R16-NATIVE-ORDINARY-AUDIO-WORK-OBSERVATION-V2.json',
                 audit=str(audit_path), auditStatus=audit['status'], auditCases=case_ids, bindings=len(audit['hashes']),
                 groups=groups, observedWork=work, previousFailedAudit=audit['previousMethodFailure'],
                 previousMethodOutcome='8PASS2FAIL; off independent-clock-alignment FAIL,13original signal cases NOT_RUN; native port terminal record missing. Previous failure retained unchanged.',
                 terminalCorrection='Observe after original audio.finish before original native_audio.take; original workload and close actions unchanged.',
                 controls='13PASS: original2batch/original5host/new5meter/new1actual-iterator; other filtered Rust cases are not run by this subset.',
                 queueScope='Existing native device port operation/presentation queues; cold read/decode lane timing and pending-I/O input require separate evidence.',
                 sourceMeterScope='Successful real selected-backend Voice iterator contributions before gain multiply; not final output frames or callback CPU.',
                 meterCpuCost='NOT_MEASURED', fullInstrumentationNeutrality='NOT_ESTABLISHED',
                 inputDuringPendingNativeIo='NOT_RUN', actualDistinctDeviceSwitch='NOT_RUN', physicalEndpointCount=1,
                 rootProductChanged=False, qualification='NOT_RUN', installationPublicationOrR17Admission=False,
                 formalProgress=progress)
    status[key] = entry
    status['next'] = 'P85-02: ordinary Native queue/sharedPCM/actual mixer-source work and post-finish owner observation recorded. Retain failed v1 pair. Continue actual input while pending Native I/O and actual distinct device evidence; Studio scheduled-clock proposal remains pending.33/48,R163/6; no installation/publication.'
    currency[key] = entry
    for item in ready['cases']:
        if item['id'] == 'P85-02-C4':
            item.setdefault('diagnosticPointers', []).append(dict(source=paths[0], pointer='/' + key, kind='inline'))
    for path, value in zip(paths[:3], [status, ready, currency]):
        write(path, value)
    samples = work['actualMixer']['successfulSamplesLowerBound']
    paragraph = ('\n2026-10-10 P85-02 Native普通音频工作量：版本1关闭组独立时钟对齐FAIL、13信号项未执行，开启组15信号/9时钟通过，但正常关闭前已释放音频对象导致终端观测缺失；失败原样保留。版本2仅把观测点移到原audio.finish之后、native_audio.take之前，隔离Release普通两组的原信号/时钟状态逐项保存在诊断中。实际' + str(work['actualCommittedTicks']) + '提交Tick、4次解码、共享PCM峰值1536000字节、32声音、热重复解码0及有界音频队列已记录；实际混音Source成功贡献' + str(samples) + '次，96个Source均Drop、待冲刷0，关闭后真实port owner完成、PCM驻留0。此前时钟对齐失败仍未解释，不把后来通过当作消失。音频I/O期间Native输入完整包围、真实第二设备与P86完整性能仍未验收。产品未改、Studio调度时钟提案仍等待决定；正式33/48、R16 3/6、P85-02 ACTIVE/四plan case NOT_RUN不变。证据：`' + audit_path.relative_to(ROOT).as_posix() + '`。\n')
    for path in paths[3:]:
        first, _, rest = (ROOT / path).read_text(encoding='utf8').partition('\n')
        (ROOT / path).write_text(first + '\n' + paragraph + '\n' + rest, encoding='utf8')
    # Verify the precise metadata delta before refreshing existing public mirrors.
    for path, after, exception in [(paths[0], status, {'next'}), (paths[2], currency, set())]:
        before = read(snapshots[path]['path'])
        assert set(after) - set(before) == {key}
        assert all(after[k] == v for k, v in before.items() if k not in exception)
        assert after[key] == entry
    before_ready = read(snapshots[paths[1]]['path'])
    for old, new in zip(before_ready['cases'], ready['cases']):
        expected = dict(old)
        if old['id'] == 'P85-02-C4':
            expected['diagnosticPointers'] = expected.get('diagnosticPointers', []) + [dict(source=paths[0], pointer='/' + key, kind='inline')]
        assert new == expected, old['id']
    assert all(ready[k] == v for k, v in before_ready.items() if k != 'cases')
    assert sha(plan_path) == plan_sha and sha(board_path) == board_sha
    for path, value in zip(paths[:3], [status, ready, currency]):
        assert json.loads((ROOT / path).read_text(encoding='utf8')) == value
    mirrors = []
    for mirror in (ROOT / 'public/engine-functional').rglob('*'):
        if mirror.is_file():
            source = ROOT / mirror.relative_to(ROOT / 'public/engine-functional')
            if source.is_file():
                mirror.write_bytes(source.read_bytes())
                assert sha(source) == sha(mirror)
                mirrors.append(str(mirror))
    assert len(mirrors) == 27
    # Changed documentation is a declared append; evidence inputs remain current.
    changed_document_paths = {str((ROOT / p).resolve()) for p in paths}
    for item, expected in bindings.items():
        if item not in changed_document_paths:
            assert sha(item) == expected, item
    closure = dict(status='PASS_CURRENT_NATIVE_DIAGNOSTICS_AND_UNCHANGED_FORMAL_PROGRESS',
                   beforeDocuments=snapshots, afterDocuments={p: sha(p) for p in paths}, entry=entry,
                   currentUniqueFileBindings=len(bindings), mirroredDocuments=27, acceptedUi='4PASS',
                   formalAudio=['PASS', 'PASS', 'FAIL', 'FAIL'], formalProgress=progress, qualification='NOT_RUN',
                   planSha256=plan_sha, roadmapSha256=board_sha, ownerDecision='PENDING',
                   proposal=candidate['proposal'], proposalSha256=sha(candidate['proposal']),
                   source=str(Path(__file__)), sourceSha256=sha(Path(__file__)), changedInputs=[], skips=[])
    write(out / 'post-write-verification.json', closure)
    print(json.dumps(dict(status=closure['status'], path=str(out / 'post-write-verification.json'),
                          nativeAudit=audit['status'], formalProgress=progress, bindings=len(bindings), mirrors=27)))


if __name__ == '__main__':
    main()
