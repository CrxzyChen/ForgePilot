"""Append current product evidence, retaining historical proposals and failures."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-scheduled-audio-cohort/product-adopted-1shhxl5r'
bindings, cache = {}, {}


def sha(path):
    path = (ROOT / path).resolve()
    if path not in cache:
        with path.open('rb') as stream:
            cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cache[path]


def read(path):
    bindings[str((ROOT / path).resolve())] = sha(path)
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def current(path, status='PASS'):
    value = read(path)
    assert value['status'] == status and not value.get('changedInputs') and not value.get('skips')
    for field in ['hashes', 'artifactHashes']:
        for item, expected in value.get(field, {}).items():
            assert sha(item) == expected, item
            bindings[str((ROOT / item).resolve())] = expected
    return value


def write(path, value):
    (ROOT / path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def main():
    report_path = Path(sys.argv[1]).resolve()
    report = current(report_path)
    assert report['identity'] == 'r16-scheduled-audio-source-readmission/1' and len(report['cases']) == 5
    assert report['actualDistinctDeviceSwitch'] == 'NOT_RUN' and len(report['retainedFailures']) == 3
    paths = ['docs/design/R16-IMPLEMENTATION-STATUS.json', 'docs/testing/R16-REMAINING-ACCEPTANCE.json',
             'docs/testing/ENGINE-FUNCTIONAL-SOURCE-CURRENCY.json', 'docs/rounds/ROUND-16-GAME-UI-AUDIO.md',
             'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
    status, ready, currency = map(read, paths[:3])
    plan_path, board_path = 'docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'lib/roadmap.ts'
    plan_sha, board_sha = sha(plan_path), sha(board_path)
    plan = read(plan_path)
    assert plan['accepted'] == 33
    task = next(t for r in plan['rounds'] for t in r['tasks'] if t['id'] == 'P85-02')
    assert task['status'] == 'ACTIVE' and not task['evidence'] and all(c['status'] == 'NOT_RUN' for c in task['cases'])
    policy = read('docs/testing/R16-SCHEDULED-AUDIO-SOURCE-READMISSION.json')
    device = current(BASE / 'validation-0y3sotp0/device-controls.json')
    failure = current(BASE / 'validation-0y3sotp0/output-failure-XfC6OB/result.json')
    lint = current(BASE / 'validation-0y3sotp0/current-lint-format.json')
    assert len(device['cases']) == 7 and len(failure['cases']) == 2 and len(lint['checks']) == 2
    native_work = current(status['currentP85NativeOrdinaryAudioWork']['audit'])
    native_io = current(status['currentP85NativeAudioIoInput']['audit'], 'FAIL')
    assert len(native_work['cases']) == 10 and len(native_io['cases']) == 13
    assert len(native_io['failures']) == 1
    legacy = read('artifacts/engine-functional/R16/P85-02/run-_ex190a_/result.json')
    assert [c['status'] for c in legacy['cases']] == ['PASS', 'PASS', 'FAIL', 'FAIL']
    assert status['currentP85AudioScheduledCandidate']['ownerDecision'] == 'PENDING'
    out = Path(tempfile.mkdtemp(prefix='current-product-', dir=BASE))
    snapshots = {}
    for index, path in enumerate(paths):
        snapshot = out / ('before-' + str(index) + Path(path).suffix)
        snapshot.write_bytes((ROOT / path).read_bytes())
        snapshots[path] = dict(path=str(snapshot), sha256=sha(snapshot))
    key = 'currentP85AudioScheduledImplementation'
    assert key not in status and key not in currency
    progress = '33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN'
    entry = dict(status='ADOPTED_CURRENT_SCOPED_VERIFICATION_PASS',
        authority=policy['authority'], additionalOwnerApprovalRequiredForImplementation=False,
        authorityCorrection='Previous inferred implementation approval wait withdrawn under existing Goal; no new human approval fabricated.',
        historicalProposal='docs/testing/R16-P85-AUDIO-SCHEDULED-CLOCK-ADMISSION-PROPOSAL.json',
        historicalProposalDisposition='Immutable pending preparation record; inferred implementation wait superseded only. Historical failures and whole-case decisions remain.',
        readmission=str(report_path), readmissionCases=5, sourceBindings=len(report['hashes']),
        productSources=report['mappings'], currentDefaultDevice=policy['currentDevice'],
        actualDefaultStarts=96, originalOutput=policy['currentOutput'], originalOutputCases=11,
        scheduledDeviceControls=str(BASE / 'validation-0y3sotp0/device-controls.json'), scheduledDeviceCases=7,
        failureAndCloseControls=str(BASE / 'validation-0y3sotp0/output-failure-XfC6OB/result.json'), failureAndCloseCases=2,
        currentTypecheck='artifacts/engine-functional/r16-scheduled-audio-cohort/product-adopted-1shhxl5r/source-validation-CuB0Ba/result.json',
        typecheck='1914 full current project files/4044 loaded sources/0diagnostics; no overlay or incremental cache; exact current binding reuse.',
        currentLintFormat=str(BASE / 'validation-0y3sotp0/current-lint-format.json'),
        actualDependencyGuard=policy['actualDependencyGuard'], guardCases=4,
        uiSourceApplicability=policy['uiApplicability'], currentUi=policy['currentUi'], currentUiAssertions=6, testedDpi=1.5,
        unchangedOriginalUiCases=[f'P85-01-C{i}' for i in range(1, 5)],
        historicalFormalUi=policy['historicalUi'], historicalFormalAudio='artifacts/engine-functional/R16/P85-02/run-_ex190a_/result.json',
        historicalFormalAudioCases=['PASS', 'PASS', 'FAIL', 'FAIL'],
        actualSignalCases=30, signalScope='Existing actual physical-loopback candidate off/on pair is exact adopted implementation modulo formatting. All other capture/source/artifact hashes match; no rerecording or raw rewrite.',
        clockVersion=policy['mapping'], retainedFailures=report['retainedFailures'], additionalRetainedFailures=report['additionalRetainedFailures'],
        nativeWork=status['currentP85NativeOrdinaryAudioWork']['audit'],
        nativeIoInput=status['currentP85NativeAudioIoInput']['audit'], nativeIoAuditStatus=native_io['status'],
        next='Assemble a new current-source version of the same four P85-02 cases with declared clock/source applicability and complete C4 functional work/input evidence. Actual distinct physical device remains NOT_RUN; do not invent an endpoint or promote whole acceptance.',
        formalProgress=progress, publicSdkGameIrCriteriaBudgetsOrDependenciesChanged=False,
        actualDistinctDeviceSwitch='NOT_RUN', historicalCause='UNEXPLAINED', qualification='NOT_RUN',
        installationPublicationOrActiveClientRestart=False)
    status[key] = currency[key] = entry
    status['next'] = entry['next']
    status['scope'] = '33/48;R16accepted3/6;P85-01PASSED under approved original UI revision and explicit unaffected-UI/source mapping;P85-02ACTIVE. Default audio cohort schedule adopted with current scoped evidence. Whole R16/CPU/GPU/RSS/distinct-device qualification NOT_RUN.'
    status['evidenceCurrency'] += ' Scheduled audio cohort implementation is now adopted; currentP85AudioScheduledImplementation supersedes only the historical candidate NOT_ADOPTED and inferred implementation approval wait. Exact two-module syntax mapping, current default device and targeted150%Hook check establish scoped applicability. Original UI receipts are immutable; the original audio aggregate is historical, not a current four-case PASS.'
    for item in ready['cases']:
        if item['id'].startswith('P85-01-') or item['id'].startswith('P85-02-'):
            item.setdefault('diagnosticPointers', []).append(dict(source=paths[0], pointer='/' + key, kind='inline'))
    for path, value in zip(paths[:3], [status, ready, currency]):
        write(path, value)
    paragraph = ('\n2026-10-10 P85-02产品调度已采用：依据既有R11–R18 Goal功能授权，撤销此前自行推定的额外实现审批等待，不伪造新的人类批准。每次reconcile使用私有cohort，共用20ms实际未来启动时刻；过期启动通过既有失败/回收路径退出，手工五参数调用仍立即启动。两产品模块与完整实测候选语法树等价，其余构建/捕获/原始文件一致；5项来源适用性审计、47257绑定、原30信号窗口及11损坏证据反例核对通过。当前真实默认设备96次启动、原11项输出、7调度控制、2失败/关闭、150%实际Hook控件6断言、完整1914文件TS和定向lint/格式、实际TS/Cargo四项依赖防线通过。原UI四项按未改UI行为的明确适用映射保留验收，原音频四项旧2PASS/2FAIL仅是历史回执。旧时钟两个FAIL、rich-on单await输入FAIL、历史原因未解释，以及新增来源审计器的CRLF/SourceFile容器文本两次失败均保留；后二者修正工具，没有改产品或重录。Native工作/真实I/O输入证据保持当前，I/O关闭组原信号对齐FAIL保留。真实第二设备仍NOT_RUN，后续汇总同四项当前音频功能覆盖；正式33/48、R16 3/6、P85-02 ACTIVE及四plan case NOT_RUN不变，不作P86性能、安装发布或活动客户端重启。证据：`' + report_path.relative_to(ROOT).as_posix() + '`。\n')
    for path in paths[3:]:
        first, _, rest = (ROOT / path).read_text(encoding='utf8').partition('\n')
        (ROOT / path).write_text(first + '\n' + paragraph + '\n' + rest, encoding='utf8')
    for path, after, exceptions in [(paths[0], status, {'next', 'scope', 'evidenceCurrency'}), (paths[2], currency, set())]:
        before = json.loads(Path(snapshots[path]['path']).read_text(encoding='utf8'))
        assert set(after) - set(before) == {key}
        assert all(after[k] == v for k, v in before.items() if k not in exceptions)
    before_ready = json.loads(Path(snapshots[paths[1]]['path']).read_text(encoding='utf8'))
    for before, after in zip(before_ready['cases'], ready['cases']):
        expected = dict(before)
        if before['id'].startswith('P85-01-') or before['id'].startswith('P85-02-'):
            expected['diagnosticPointers'] = expected.get('diagnosticPointers', []) + [dict(source=paths[0], pointer='/' + key, kind='inline')]
        assert after == expected
    assert all(ready[k] == v for k, v in before_ready.items() if k != 'cases')
    assert hashlib.sha256((ROOT / plan_path).read_bytes()).hexdigest() == plan_sha
    assert hashlib.sha256((ROOT / board_path).read_bytes()).hexdigest() == board_sha
    mirrors = []
    for mirror in (ROOT / 'public/engine-functional').rglob('*'):
        if mirror.is_file():
            source = ROOT / mirror.relative_to(ROOT / 'public/engine-functional')
            if source.is_file():
                mirror.write_bytes(source.read_bytes())
                assert hashlib.sha256(source.read_bytes()).digest() == hashlib.sha256(mirror.read_bytes()).digest()
                mirrors.append(str(mirror))
    assert len(mirrors) == 27
    allowed_documents = {str((ROOT / p).resolve()) for p in paths}
    changed = [p for p, h in bindings.items() if p not in allowed_documents and hashlib.sha256(Path(p).read_bytes()).hexdigest() != h]
    assert not changed, changed
    closure = dict(status='PASS_CURRENT_SCHEDULED_PRODUCT_AND_UNCHANGED_FORMAL_PROGRESS',
        beforeDocuments=snapshots, afterDocuments={p: hashlib.sha256((ROOT / p).read_bytes()).hexdigest() for p in paths},
        entry=entry, currentUniqueBindings=len(bindings), mirroredDocuments=27,
        formalProgress=progress, planSha256=plan_sha, roadmapSha256=board_sha,
        originalFormalAudioSourceScope='Historical; exact immutable receipt retained',
        currentUiScope='Original approved UI cases with declared narrow applicability, not replay',
        qualification='NOT_RUN', source=str(Path(__file__)), sourceSha256=sha(Path(__file__)), changedInputs=[], skips=[])
    write(out / 'post-write-verification.json', closure)
    print(json.dumps(dict(status=closure['status'], path=str(out / 'post-write-verification.json'), bindings=len(bindings), mirrors=27, formalProgress=progress)))


if __name__ == '__main__':
    main()
