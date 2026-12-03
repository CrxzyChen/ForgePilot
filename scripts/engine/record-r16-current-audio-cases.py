"""Record the current3PASS/1FAIL without changing formal progress."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
cache, bindings = {}, {}


def sha(path):
    path = (ROOT / path).resolve()
    if path not in cache:
        with path.open('rb') as stream:
            cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cache[path]


def read(path):
    path = (ROOT / path).resolve()
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


def current(path):
    value = read(path)
    assert not value.get('skips') and not value.get('changedInputs')
    for field in ['hashes', 'artifactHashes']:
        for item, expected in value.get(field, {}).items():
            assert sha(item) == expected, item
            bindings[str((ROOT / item).resolve())] = expected
    return value


def write(path, value):
    (ROOT / path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def main():
    receipt_path, equivalence_path = [Path(p).resolve() for p in sys.argv[1:]]
    report, equivalence = current(receipt_path), current(equivalence_path)
    assert report['status'] == 'FAIL' and report['measurementVersion'] == 'r16-p85-audio-current-case-assembly/3'
    assert [c['status'] for c in report['cases']] == ['PASS', 'PASS', 'FAIL', 'PASS']
    assert report['admissionValidationError'] is None and len(report['failures']) == 1
    assert report['cases'][2]['coverageStatus'] == 'INCOMPLETE'
    assert report['cases'][2]['details']['distinctPhysicalSwitch'] == 'NOT_RUN'
    assert 'one physical endpoint' in report['cases'][2]['error']
    assert equivalence['status'] == 'PASS' and len(equivalence['cases']) == 2
    controls = read(receipt_path.parent / 'admission-controls.json')
    assert controls['status'] == 'PASS' and len(controls['cases']) == 17
    assert all(c['status'] == 'PASS' for c in controls['cases'])
    paths = ['docs/design/R16-IMPLEMENTATION-STATUS.json', 'docs/testing/R16-REMAINING-ACCEPTANCE.json',
             'docs/testing/ENGINE-FUNCTIONAL-SOURCE-CURRENCY.json', 'docs/rounds/ROUND-16-GAME-UI-AUDIO.md',
             'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
    status, ready, currency = map(read, paths[:3])
    plan_path, board_path = 'docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'lib/roadmap.ts'
    plan_sha, board_sha = sha(plan_path), sha(board_path)
    plan = read(plan_path)
    assert plan['accepted'] == 33
    task = next(t for r in plan['rounds'] for t in r['tasks'] if t['id'] == 'P85-02')
    assert task['status'] == 'ACTIVE' and all(c['status'] == 'NOT_RUN' for c in task['cases']) and not task['evidence']
    out = Path(tempfile.mkdtemp(prefix='current-cases-', dir=receipt_path.parent.parent))
    snapshots = {}
    for index, path in enumerate(paths):
        snapshot = out / ('before-' + str(index) + Path(path).suffix)
        snapshot.write_bytes((ROOT / path).read_bytes())
        snapshots[path] = dict(path=str(snapshot), sha256=sha(snapshot))
    # The report bound the exact pre-append status document. Preserve it as a
    # snapshot; only this declared new entry/next changes, all used fields stay exact.
    status_binding = str((ROOT / paths[0]).resolve())
    assert report['hashes'][status_binding] == snapshots[paths[0]]['sha256']
    key = 'currentP85AudioCasesV3'
    assert key not in status and key not in currency
    work = report['cases'][3]['details']
    entry = dict(status='CURRENT_THREE_CASES_PASS_PHYSICAL_DEVICE_CASE_INCOMPLETE',
        receipt=str(receipt_path), caseStatuses={c['id']:c['status'] for c in report['cases']},
        retainedOverallStatus='FAIL', remainingFailure=report['failures'][0],
        originalCaseIds=[c['id'] for c in report['cases']], casesAcceptedIntoPlan=False,
        sourceBindings=len(report['hashes']), rejectedCorruptions=17,
        assembly='docs/testing/R16-P85-02-CURRENT-ASSEMBLY-V3.json',
        availableCurrentCommand='python -X utf8 scripts/engine/check-p85-audio-current-v3.py',
        planRunnerRegistrationChanged=False,
        nativeWork=work['nativeWork'], nativeInputAcceptedAndCommitted=36, nativeInputsEnclosedByActualIo=16,
        studioInputAckMs=work['studioInput']['elapsedMs'], studioActualAwait=work['studioInput']['spans'],
        actualStudioTerminalTick=report['cases'][0]['details']['actualStudioTerminalTick'],
        fixedStudioJourneyTicks=700, originalSignalChecks=dict(studio=15,native=90),
        semanticAndEmittedEquivalence=str(equivalence_path), semanticFlagMutationControls=4,
        priorChildTreeClaimCorrection=equivalence['correction'],
        retainedPrinterAdapterFailure=equivalence['retainedPrinterAdapterFailure'],
        firstCurrentAssemblyFailure=report['firstExecutionRetained'],
        assemblyAdapterCorrection=report['adapterRevision'],
        historicalFormalAudio=report['preservedHistoricalAudio'], retainedScheduledFailures=report['retainedScheduledFailures'],
        currentStatusSourceAdmission=dict(originalHash=snapshots[paths[0]]['sha256'], snapshot=snapshots[paths[0]]['path'],
            scope='Exact current case-source inputs before declared metadata append; all case-used status entries remain unchanged.'),
        next='P85-02-C3 requires a second real audio output endpoint for actual A-to-B-to-A, loss/recovery and retirement coverage. Software C1/C2/C4 evidence is now assembled; preserve historical FAIL and do not repeat unchanged recordings or request administrator access. P86-01 depends on complete P85-02 and stays unadmitted.',
        actualDistinctDeviceSwitch='NOT_RUN', qualification='NOT_RUN',
        formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN', installationPublicationOrActiveClientRestart=False)
    status[key] = currency[key] = entry
    status['next'] = entry['next']
    for item in ready['cases']:
        if item['id'].startswith('P85-02-'):
            item.setdefault('diagnosticPointers', []).append(dict(source=paths[0], pointer='/' + key, kind='inline'))
    for path, value in zip(paths[:3], [status, ready, currency]):
        write(path, value)
    paragraph = ('\n2026-10-10 P85-02当前同四案例汇总完成：C1/C2/C4 PASS，C3因仅一个真实端点的A→B→A切换未测而FAIL/INCOMPLETE，整体仍FAIL；17个拒绝控制通过，50244来源绑定。原700Tick连续发布前缀、原动作与96启停/4解码完整，实际两候选捕获末Tick均701，额外末行无audio；不改原始记录、不减负载。首版汇总错误地把末Tick要求为700且把distinctDeviceSwitch:false当成字符串，2PASS/2FAIL及其审计错误保留，V3只显式修正字段适配并移除无授权的额外1秒输入检查，不增加性能容许。完整语义标志及编译后代码补核对两个当前模块与实测候选等价，const/let、type-only、cohort参数和启动时刻四篡改拒绝；旧child-tree漏标志表述已明确补充，printFile保留原位置换行导致的工具FAIL保留。Native700Tick普通混音贡献30438599、队列峰0、共享PCM1536000字节、热重复解码0及最终owner/PCM回收通过；36键输入各提交一次，其中16按键完整位于真实后台设备I/O区间。Studio正常游戏IPC ACK' + str(work['studioInput']['elapsedMs']) + 'ms完整位于单次真实load等待。旧时钟/rich-on输入/Native关闭观测组信号对齐失败仍保留，未证明回调CPU、物理键盘或guest到可见响应。当前命令为`python -X utf8 scripts/engine/check-p85-audio-current-v3.py`，旧plan runner/四plan case/正式33/48和R16 3/6未改；当前唯一未满足的音频功能案例是实际第二设备，P86接线仍等待整项音频通过，不再请求管理员或重跑相同录制。证据：`' + receipt_path.relative_to(ROOT).as_posix() + '`。\n')
    for path in paths[3:]:
        first, _, rest = (ROOT / path).read_text(encoding='utf8').partition('\n')
        (ROOT / path).write_text(first + '\n' + paragraph + '\n' + rest, encoding='utf8')
    before_status = json.loads(Path(snapshots[paths[0]]['path']).read_text(encoding='utf8'))
    before_currency = json.loads(Path(snapshots[paths[2]]['path']).read_text(encoding='utf8'))
    assert set(status) - set(before_status) == {key} and set(currency) - set(before_currency) == {key}
    assert all(status[k] == v for k, v in before_status.items() if k != 'next')
    assert all(currency[k] == v for k, v in before_currency.items())
    before_ready = json.loads(Path(snapshots[paths[1]]['path']).read_text(encoding='utf8'))
    for old, new in zip(before_ready['cases'], ready['cases']):
        expected = dict(old)
        if old['id'].startswith('P85-02-'):
            expected['diagnosticPointers'] = expected.get('diagnosticPointers', []) + [dict(source=paths[0], pointer='/' + key, kind='inline')]
        assert new == expected
    assert all(ready[k] == v for k, v in before_ready.items() if k != 'cases')
    assert hashlib.sha256((ROOT / plan_path).read_bytes()).hexdigest() == plan_sha
    assert hashlib.sha256((ROOT / board_path).read_bytes()).hexdigest() == board_sha
    mirrors = 0
    for mirror in (ROOT / 'public/engine-functional').rglob('*'):
        if mirror.is_file():
            source = ROOT / mirror.relative_to(ROOT / 'public/engine-functional')
            if source.is_file():
                mirror.write_bytes(source.read_bytes())
                assert mirror.read_bytes() == source.read_bytes()
                mirrors += 1
    assert mirrors == 27
    allowed = {str((ROOT / p).resolve()) for p in paths}
    changed = [p for p,h in bindings.items() if p not in allowed and hashlib.sha256(Path(p).read_bytes()).hexdigest() != h]
    assert not changed, changed
    closure = dict(status='PASS_CURRENT_CASE_RECORD_WITH_RETAINED_HARDWARE_FAIL', entry=entry,
        beforeDocuments=snapshots, afterDocuments={p:hashlib.sha256((ROOT/p).read_bytes()).hexdigest() for p in paths},
        currentUniqueBindings=len(bindings), mirroredDocuments=mirrors, formalProgress=entry['formalProgress'],
        currentCaseVector=['PASS','PASS','FAIL','PASS'], originalAggregateRetained=True,
        planSha256=plan_sha, roadmapSha256=board_sha, qualification='NOT_RUN',
        changedInputs=[], skips=[], source=str(Path(__file__)), sourceSha256=sha(Path(__file__)))
    write(out / 'post-write-verification.json', closure)
    print(json.dumps(dict(status=closure['status'], path=str(out / 'post-write-verification.json'), mirrors=mirrors,
                          bindings=len(bindings), formalProgress=entry['formalProgress'])))


if __name__ == '__main__':
    main()
