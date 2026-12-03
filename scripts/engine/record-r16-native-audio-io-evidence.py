"""Append actual native I/O/input outcomes without promoting formal cases."""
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
    assert audit['identity'] == 'r16-native-audio-io-input-audit/1'
    source_status=read('docs/design/R16-IMPLEMENTATION-STATUS.json')
    baseline=current(source_status['currentP85NativeOrdinaryAudioWork']['audit'])
    assert baseline['status']=='PASS'
    work_case=next(c for c in audit['cases'] if c['id']=='original-full-work-owner-and-mixer-assertions')
    assert work_case['status']=='PASS'
    work=work_case['details']
    case_ids={c['id']:c['status'] for c in audit['cases']}
    input_cases=[c for c in audit['cases'] if c['id'].endswith('-actual-pending-io-input-and-authoritative-commit')]
    assert len(input_cases)==2
    io_cases=[c for c in audit['cases'] if c['id'].endswith('-actual-io-spans-and-real-four-decodes')]
    assert len(io_cases)==2 and all(c['status']=='PASS' for c in io_cases)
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
    out = Path(tempfile.mkdtemp(prefix='current-native-io-', dir=ROOT / 'artifacts/engine-functional/r16-native-audio-work'))
    snapshots = {}
    for index, path in enumerate(paths):
        snapshot = out / ('before-' + str(index) + Path(path).suffix)
        snapshot.write_bytes((ROOT / path).read_bytes())
        snapshots[path] = dict(path=str(snapshot), sha256=sha(snapshot))
    key = 'currentP85NativeAudioIoInput'
    assert key not in status and key not in currency
    groups = []
    for group in audit['groups']:
        groups.append(dict(name=group['name'], capture=group['capture'], raw=group['raw'],
                           originalSignal=group['signal'], originalSignalStatuses=[c['status'] for c in group['signalCases']],
                           originalSignalCasesNotRun=group['originalSignalCasesNotRun'],
                           originalClock=group['clocks'], originalClockStatuses=[c['status'] for c in group['clockCases']]))
    progress = '33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN'
    entry=dict(status='ACTUAL_NATIVE_IO_INPUT_ENCLOSURE_PASSED' if all(c['status']=='PASS' for c in input_cases) else 'ACTUAL_NATIVE_IO_CAPTURE_WITH_RETAINED_INPUT_ENCLOSURE_FAILURE',
               contract='docs/testing/R16-NATIVE-AUDIO-IO-INPUT-OBSERVATION.json',audit=str(audit_path),auditStatus=audit['status'],
               auditCases=case_ids,bindings=len(audit['hashes']),groups=groups,inputCases=input_cases,ioCases=io_cases,
               checksNotRun=audit['checksNotRun'],observedWork=work,previousNativeWork=source_status['currentP85NativeOrdinaryAudioWork']['audit'],
               controls='22PASS: original2batch/original5host/original6residency/new5meter/new1iterator/new3IO controls; other filtered cases NOT_RUN.',
               ioScope='Real selected-backend inventory and original read/decode closure; brackets never expanded to IPC queue or two calls.',
               inputScope='Addressed posted Enter to matching owned PID/birth/title, accepted ui:activate receipt and original authoritative audit sequence; physical input and guest-to-visible latency NOT_MEASURED.',
               allAttemptsRetained=True,rootProductChanged=False,qualification='NOT_RUN',actualDistinctDeviceSwitch='NOT_RUN',
               physicalEndpointCount=1,installationPublicationOrR17Admission=False,formalProgress=progress)
    status[key] = entry
    status['next']='P85-02: actual Native IO/input fixed off/on pair recorded with every outcome retained. Review current input enclosure cases; actual distinct device remains NOT_RUN and Studio scheduled-clock proposal pending.33/48,R163/6; no installation/publication.'
    currency[key] = entry
    for item in ready['cases']:
        if item['id'] == 'P85-02-C4':
            item.setdefault('diagnosticPointers', []).append(dict(source=paths[0], pointer='/' + key, kind='inline'))
    for path, value in zip(paths[:3], [status, ready, currency]):
        write(path, value)
    input_outcome='/'.join(c['status'] for c in input_cases)
    paragraph=('\n2026-10-10 P85-02 Native真实I/O期间输入：冻结隔离新版与关闭/开启观测各一普通32voice/fourclip/700Tick旅程，在三个固定等待Tick边界发起实际设备枚举并向自建PID/出生时间/标题匹配窗口发送Enter，共18个键事件/组。实际后台枚举与原读取解码调用边界完整记录，原Result及所有尝试保留；原生输入完整落在单次实际I/O内且按原审计序号进入提交Tick的两组结果为'+input_outcome+'，具体失败/通过及未执行反例见逐项报告。原工作量/关闭owner/PCM退休断言通过；音频与时钟原检查逐项保留，不能用后一次通过抹去此前对齐失败。22项原回归与观测器控制通过。未证明物理输入、guest读输入到可见响应、回调CPU或P86完整性能；实际第二设备仍NOT_RUN，Studio时钟准入决定仍待定。正式33/48、R16 3/6、P85-02 ACTIVE/四plan case NOT_RUN不变。证据：`'+audit_path.relative_to(ROOT).as_posix()+'`。\n')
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
    closure = dict(status='PASS_CURRENT_NATIVE_IO_DIAGNOSTICS_AND_UNCHANGED_FORMAL_PROGRESS',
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
