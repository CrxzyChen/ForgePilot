"""Record the owner's hardware deferral and executed P86 case coverage."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
RESULT = 'artifacts/engine-functional/R16/P86-01/run-dmrtldvt/result.json'
CONFIG = 'docs/testing/R16-P86-INTEGRATION-CURRENT-ASSEMBLY-V2.json'


def sha(path):
    with (ROOT/path).resolve().open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads((ROOT/path).read_text(encoding='utf8'))


def write(path, value):
    (ROOT/path).write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf8')


def main():
    result, policy = read(RESULT), read(CONFIG)
    assert result['measurementVersion'] == policy['identity']
    assert result['status'] == 'FAIL' and result['formalAdmission'] is False
    assert not result['changedInputs'] and not result['skips'] and result['admissionValidationError'] is None
    assert [c['id'] for c in result['cases']] == policy['caseIds']
    assert [c['status'] for c in result['cases']] == ['PASS', 'PASS', 'PASS', 'FAIL']
    assert result['failures'] == ['P86-01-C4'] and len(result['rejectionControls']) == 11
    assert all(c['status'] == 'PASS' for c in result['rejectionControls'])
    assert result['actualDistinctDeviceSwitch'] == 'DEFERRED_NOT_RUN'
    bindings = {**result['hashes'], **result['artifactHashes'], str((ROOT/RESULT).resolve()):sha(RESULT)}
    for path, expected in bindings.items():
        assert sha(path) == expected, path
    owner = read(policy['ownerDeferral'])
    assert owner['ownerInstruction'] == '没有 先跳过' and owner['status'] == 'TEMPORARILY_DEFERRED_BY_OWNER'
    paths = ['docs/design/R16-IMPLEMENTATION-STATUS.json', 'docs/testing/R16-REMAINING-ACCEPTANCE.json',
             'docs/testing/ENGINE-FUNCTIONAL-SOURCE-CURRENCY.json', 'docs/rounds/ROUND-16-GAME-UI-AUDIO.md',
             'docs/ENGINE-FRAMEWORK-WORKFLOW.md', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'lib/roadmap.ts']
    out = Path(tempfile.mkdtemp(prefix='record-', dir=ROOT/'artifacts/engine-functional/R16/P86-01'))
    before = {}
    for index, path in enumerate(paths):
        snapshot = out/('before-'+str(index)+Path(path).suffix)
        snapshot.write_bytes((ROOT/path).read_bytes())
        before[path] = dict(path=str(snapshot), sha256=sha(snapshot))
    status, remaining, currency = map(read, paths[:3])
    plan = read(paths[5])
    old_plan = copy.deepcopy(plan)
    round16 = next(r for r in plan['rounds'] if r['code'] == 'R16')
    task = next(t for t in round16['tasks'] if t['id'] == 'P86-01')
    assert plan['accepted'] == 33 and round16['accepted'] == 3
    assert task['status'] == 'PLANNED' and task['runner'] == dict(status='NOT_IMPLEMENTED', command=None)
    assert not task['evidence'] and all(c['status'] == 'NOT_RUN' for c in task['cases'])
    assert next(t for t in round16['tasks'] if t['id'] == 'P85-02')['status'] == 'ACTIVE'
    # The existing dependency guard requires PASSED prerequisites for ACTIVE.
    # Keep that formal rule; record the authorized work separately and register
    # its executable checker without pretending prerequisites passed.
    task['runner'] = policy['runner']
    key = 'currentP86IntegrationWork'
    assert key not in status and key not in currency
    entry = dict(identity='r16-owner-deferred-output-current-p86-work/1',
                 status='OWNER_AUTHORIZED_WORK_CURRENT_THREE_CASES_PASS_ONE_INCOMPLETE',
                 authority=policy['ownerDeferral'], ownerInstruction=owner['ownerInstruction'],
                 contract=CONFIG, receipt=RESULT, firstAdapterFailure=policy['firstExecution'],
                 sourceAdapter='scripts/engine/check-p86-integration-current-v2.py',
                 caseStatuses={c['id']:c['status'] for c in result['cases']},
                 actualCheckedSourceBindings=len(result['hashes']), rejectionControls=11,
                 publicDelivery=policy['receipts']['publicDelivery'], publicDeliveryCases=6,
                 authoring=policy['receipts']['authoring'], authoringCases=5,
                 template=policy['receipts']['template'], templateCases=4,
                 crossHostAudio=policy['receipts']['audioParity'], crossHostAudioChecks=4,
                 sameAudioSdkActualHostStates=640, sameAudioSdkReferenceStates=160,
                 studioAudioPublicationsMatched=700, actualAudioMessages=13, noChangeAudioPublications=687,
                 sharedUiDocument=policy['uiDocumentSha256'], actualUiScales=[1, 1.5, 2],
                 commonUiHitTestsAcrossHosts=12, hiddenDisabledReleasePairsAcrossHosts=6,
                 threeProjectRulePreservingReopens=True, sourceInverseRestores='IR_BYTES_ONLY',
                 sourceApplicability='Exactly two adopted audio module mappings; unchanged native binary/font/exact package and three declared external TS exclusions for original100% native input scope only. All raw artifacts strict. Administrative plan/board inputs stored as execution snapshots.',
                 audioPhysicalSwitch='DEFERRED_NOT_RUN', audioAuxiliaryCaseVector=['PASS', 'PASS', 'FAIL', 'PASS'],
                 unresolvedMeasurementCase='P86-01-C4',
                 unresolvedWindowFailures=result['cases'][3]['details']['retainedUiOptionFailures'],
                 historicalCause='UNEXPLAINED',
                 formalRegistration='P86-01 remains PLANNED while P85-02 prerequisite is ACTIVE; its runner is AVAILABLE. Owner-authorized integration work does not modify original dependency acceptance or phase status.',
                 formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;P86-01_NOT_ACCEPTED',
                 qualification='NOT_RUN',
                 next='Continue P86 C4 measured/default integration and the retained window focus/geometry investigation with event-level, owned-window evidence when a relevant new run is justified. Do not repeat unchanged recordings solely to obtain PASS. Physical second-output work resumes only on owner request or a supplied real second output; no recurring hardware prompt.',
                 productSdkCriteriaBudgetsDependenciesOrCaseAssertionsChanged=False,
                 installationPublicationSystemSettingsOrActiveClientRestart=False)
    status[key] = currency[key] = entry
    status['next'] = entry['next']
    added_pointers = {}
    for c in remaining['cases']:
        if c['id'] in ['P85-02-C3', *policy['caseIds']]:
            pointer = dict(source=paths[0], pointer='/'+key, kind='inline')
            c.setdefault('diagnosticPointers', []).append(pointer)
            added_pointers[c['id']] = pointer
    for path, value in zip(paths[:3], [status, remaining, currency]):
        write(path, value)
    write(paths[5], plan)
    board_before = (ROOT/paths[6]).read_text(encoding='utf8')
    old_first = "firstAcceptance: 'P85-02 音频播放与设备生命周期'"
    old_scope = 'R16合同/基线及游戏UI四案例通过，总33/48；当前P85-02音频与设备'
    assert board_before.count(old_first) == board_before.count(old_scope) == 1
    board_after = board_before.replace(old_first, "firstAcceptance: 'P86-01 SDK、两端宿主与人工/AI接线'")
    board_after = board_after.replace(old_scope, 'R16已通过33/48；第二物理输出暂缓，当前推进P86两端集成')
    (ROOT/paths[6]).write_text(board_after, encoding='utf8')
    note = ('\n2026-10-10 负责人“没有 先跳过”：暂缓第二真实输出的Studio/Player物理A→B→A，继续P86两端集成；原音频C3仍FAIL/INCOMPLETE、物理检查NOT_RUN，不再自动催设备。P86原四案例入口已执行：C1/C2/C3 PASS、C4 FAIL/INCOMPLETE，49864当前绑定无执行中变更、11拒绝控制通过。同一SDK声音在两个真实宿主640状态匹配，Studio普通/观测700发布相同；三倍率两端同UI文档12项命中与6组隐藏/禁用释放对照、人工/MCP同IR与4拒绝审计、6模板初始化及3次本地规则保持重开均验证。100%原生输入仅复用既有字节相同夹具/二进制/字体的限定准入，第一适配器未处理此范围的FAIL原件保留；原150%UI开关的两次焦点/尺寸失败仍未解释，C4不作通过或全性能资格。P86 runner登记AVAILABLE，因P85-02未验收，正式任务/依赖仍PLANNED/原样；当前工作状态见currentP86IntegrationWork。正式33/48、R16 3/6不增，无产品/SDK/预算/系统设置/安装发布改动。证据：`'+RESULT+'`。\n')
    for path in paths[3:5]:
        first, _, rest = (ROOT/path).read_text(encoding='utf8').partition('\n')
        (ROOT/path).write_text(first+'\n'+note+'\n'+rest, encoding='utf8')
    old_status, old_remaining, old_currency = [json.loads(Path(before[p]['path']).read_text(encoding='utf8')) for p in paths[:3]]
    assert set(status)-set(old_status) == {key}
    assert all(status[k] == v for k, v in old_status.items() if k != 'next')
    assert set(currency)-set(old_currency) == {key} and all(currency[k] == v for k, v in old_currency.items())
    for old, new in zip(old_remaining['cases'], remaining['cases']):
        expected = copy.deepcopy(old)
        if old['id'] in added_pointers:
            expected.setdefault('diagnosticPointers', []).append(added_pointers[old['id']])
        assert new == expected
    assert all(remaining[k] == v for k, v in old_remaining.items() if k != 'cases')
    expected_plan = copy.deepcopy(old_plan)
    next(t for r in expected_plan['rounds'] for t in r['tasks'] if t['id'] == 'P86-01')['runner'] = policy['runner']
    assert plan == expected_plan
    for path in paths[3:5]:
        old = Path(before[path]['path']).read_text(encoding='utf8')
        first, _, rest = old.partition('\n')
        assert (ROOT/path).read_text(encoding='utf8') == first+'\n'+note+'\n'+rest
    for path, snapshot in policy['administrativeBefore'].items():
        assert sha(before[path]['path']) == snapshot['sha256']
    mirrors = 0
    for mirror in (ROOT/'public/engine-functional').rglob('*'):
        if mirror.is_file():
            source = ROOT/mirror.relative_to(ROOT/'public/engine-functional')
            if source.is_file():
                mirror.write_bytes(source.read_bytes())
                assert sha(mirror) == sha(source)
                mirrors += 1
    assert mirrors == 27
    assert all(sha(path) == h for path, h in bindings.items())
    post = dict(status='PASS_SCOPED_WORK_RECORDED_NO_ACCEPTANCE_PROMOTION',
                entry=entry, beforeDocuments=before, afterDocuments={p:sha(p) for p in paths},
                evidenceBindingsUnchanged=len(bindings), mirrors=mirrors,
                onlyPlanRunnerChanged=True, originalCasesStatusesCountsDependenciesPreserved=True,
                qualification='NOT_RUN', changedInputs=[], skips=[])
    path = out/'post-write-verification.json'
    path.write_text(json.dumps(post, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print(json.dumps(dict(status=post['status'], path=str(path), bindings=len(bindings), mirrors=mirrors)), flush=True)


if __name__ == '__main__':
    main()
