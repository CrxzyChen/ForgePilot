"""Record scoped current P86 proof without admitting the deferred prerequisite."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
RESULT = 'artifacts/engine-functional/R16/P86-01/run-v3-zrtw9lcu/result.json'
CONFIG = 'docs/testing/R16-P86-INTEGRATION-CURRENT-ASSEMBLY-V3.json'


def read(path):
    return json.loads((ROOT/path).read_text(encoding='utf8'))


def sha(path):
    with (ROOT/path).open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


def write(path,value):
    (ROOT/path).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


def main():
    result,policy = read(RESULT),read(CONFIG)
    assert result['status'] == 'PASS' and result['measurementVersion'] == policy['identity']
    assert [c['id'] for c in result['cases']] == policy['caseIds']
    assert [c['status'] for c in result['cases']] == ['PASS']*4
    assert not result['failures'] and not result['skips'] and not result['changedInputs']
    assert not result['formalAdmission'] and result['qualification'] == 'NOT_RUN'
    assert result['historicalCause'] == 'UNEXPLAINED' and result['fullMeasurementNeutrality'] == 'INCOMPLETE'
    assert len(result['rejectionControls']) == 11 and all(c['status'] == 'PASS' for c in result['rejectionControls'])
    bindings = result['hashes'] | result['artifactHashes'] | {str(ROOT/RESULT):sha(RESULT)}
    for p,h in bindings.items():
        assert sha(p) == h,p
    paths = ['docs/design/R16-IMPLEMENTATION-STATUS.json','docs/testing/ENGINE-FUNCTIONAL-SOURCE-CURRENCY.json',
             'docs/testing/R16-REMAINING-ACCEPTANCE.json','docs/design/ENGINE-FUNCTIONAL-PLAN.json',
             'docs/rounds/ROUND-16-GAME-UI-AUDIO.md','docs/ENGINE-FRAMEWORK-WORKFLOW.md']
    out = Path(tempfile.mkdtemp(prefix='record-functional-',dir=ROOT/'artifacts/engine-functional/R16/P86-01'))
    before = {}
    for i,p in enumerate(paths):
        snapshot = out/('before-'+str(i)+Path(p).suffix)
        snapshot.write_bytes((ROOT/p).read_bytes())
        before[p] = dict(snapshot=str(snapshot),sha256=sha(snapshot))
    status,currency,remaining,plan = map(read,paths[:4])
    original_plan = copy.deepcopy(plan)
    tasks = {t['id']:t for r in plan['rounds'] for t in r['tasks']}
    assert plan['accepted'] == 33 and tasks['P85-02']['status'] == 'ACTIVE'
    task = tasks['P86-01']
    assert task['runner'] == policy['previousRunner'] and task['status'] == 'PLANNED'
    assert not task['evidence'] and all(c['status'] == 'NOT_RUN' for c in task['cases'])
    task['runner'] = policy['runner']
    key = 'currentP86FunctionalEntryParity'
    assert key not in status and key not in currency
    entry = dict(identity='r16-p86-current-functional-entry-parity/1',status='FOUR_SCOPED_CASES_PASS_FORMAL_PREREQUISITE_DEFERRED',
                 authority=policy['ownerDeferral'],contract=CONFIG,receipt=RESULT,sourceAdapter='scripts/engine/check-p86-integration-current-v3.py',
                 caseStatuses={c['id']:c['status'] for c in result['cases']},previousAssembly=policy['previousAssembly'],
                 playerCollection=policy['playerCollection'],playerAudit=policy['playerAudit'],
                 player=dict(realWindows=6,actualDpi=144,originalAssertions=180,ordinaryDecisionsCommittedOnce=138,
                             acceptedUiInputs=180,pairedRgbImages=9,audioCursorPairs=192,retiredEventHooks=30,rawRejectionControls=16),
                 studioGate=policy['studioGate'],studioAudit=policy['studioAudit'],studioMethod=policy['studioMethod'],
                 studio=dict(realWindows=6,originalActions=120,dpr=[1,1.5,2],pairedRgbImages=129,audioCursorPairs=192,
                             observedAndDefaultCurrentWholeSourceBuilds=True,originalP95LimitMs=100),
                 sourceBindings=len(result['hashes']),assemblyRejectionControls=11,
                 criteriaInterpretation=policy['criteriaInterpretation'],
                 retainedHistoricalWindowFailures=['dpi-1.5-rep-0-observed-True','dpi-1.5-rep-1-observed-True'],
                 retainedFirstPendingComparisonFailure='artifacts/engine-functional/r16-p86-player-counter-entry/run-dhoq3uuj/result.json',
                 historicalCause='UNEXPLAINED',fullMeasurementNeutrality='INCOMPLETE',
                 physicalDistinctDeviceSwitch='DEFERRED_NOT_RUN',qualification='NOT_RUN',formalAdmission=False,
                 formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;P86-01PLANNED',
                 next='Current P86 functional entry comparison is complete for its declared scope. Address remaining R16 numerical qualification from current frozen measurements and existing failures, beginning with Studio memory-growth attribution and the tolerance decision; do not retry unchanged whole matrices or prompt for a second physical output. Keep formal prerequisites and whole-round completion unadmitted.',
                 productSdkOriginalCriteriaBudgetsOrAssertionsChanged=False,installationPublicationSystemSettingsOrActiveClientRestart=False)
    status[key] = currency[key] = entry
    status['next'] = entry['next']
    for c in remaining['cases']:
        if c['id'] in policy['caseIds']:
            c.setdefault('diagnosticPointers',[]).append(dict(source=paths[0],pointer='/'+key,kind='inline'))
    for p,d in zip(paths[:4],[status,currency,remaining,plan]):
        write(p,d)
    note = ('\n2026-10-10 P86默认/观测入口功能对照补齐：当前四项集成支持证据PASS，原验收标准和性能预算未变。原版Release Player实际144DPI的6窗完成180条原断言、138条输入各提交一次、9对RGB图相同、192对声音启停及30钩子回收；三组完整输入旅程包含主动失焦/恢复、尺寸改变、隐藏/禁用捕获释放、重复/孤立键事件。当前源码Studio的6窗在原DPR1/1.5/2完成120次原输入、129对RGB图、192对声音启停，原100ms P95限制全部通过。两个独立审计及16条原始Player拒绝控制通过；集成装配53627绑定、11条拒绝控制通过。第一pending全量比较FAIL保留，V2仅把异步队列瞬时占用从语义身份中分开并保留原256界限和两侧完整账本。旧150%连续输入的2次焦点/尺寸失败仍FAIL、原因UNEXPLAINED、完整测量中立性INCOMPLETE；本次功能对照不替代旧失败或完成整轮RSS/GPU/CPU资格。物理第二输出仍按负责人暂缓；正式33/48、R16 3/6及原依赖不变，P86-01仍PLANNED、原案例NOT_RUN，runner指向v3。旧currentP86IntegrationWork保留，新入口见currentP86FunctionalEntryParity。证据：`'+RESULT+'`。\n')
    for p in paths[4:]:
        first,_,rest = (ROOT/p).read_text(encoding='utf8').partition('\n')
        (ROOT/p).write_text(first+'\n'+note+'\n'+rest,encoding='utf8')
    for p in paths[:2]:
        old = json.loads(Path(before[p]['snapshot']).read_text(encoding='utf8'))
        now = read(p)
        assert set(now)-set(old) == {key}
        assert all(now[k] == v for k,v in old.items() if not (p == paths[0] and k == 'next'))
    old_remaining = json.loads(Path(before[paths[2]]['snapshot']).read_text(encoding='utf8'))
    for old,new in zip(old_remaining['cases'],remaining['cases']):
        expected = copy.deepcopy(old)
        if old['id'] in policy['caseIds']:
            expected.setdefault('diagnosticPointers',[]).append(dict(source=paths[0],pointer='/'+key,kind='inline'))
        assert new == expected
    expected_plan = copy.deepcopy(original_plan)
    next(t for r in expected_plan['rounds'] for t in r['tasks'] if t['id'] == 'P86-01')['runner'] = policy['runner']
    assert plan == expected_plan
    mirrors = 0
    for mirror in (ROOT/'public/engine-functional').rglob('*'):
        if mirror.is_file():
            source = ROOT/mirror.relative_to(ROOT/'public/engine-functional')
            if source.is_file():
                mirror.write_bytes(source.read_bytes())
                assert sha(mirror) == sha(source)
                mirrors += 1
    assert mirrors == 27
    assert all(sha(p) == h for p,h in bindings.items())
    report = dict(status='PASS_SCOPED_FUNCTIONAL_WORK_RECORDED_NO_ACCEPTANCE_PROMOTION',entry=entry,beforeDocuments=before,
                  afterDocuments={p:sha(p) for p in paths},immutableBindings=len(bindings),mirrors=mirrors,
                  originalCasesCountsStatusesDependenciesAndOldEntriesPreserved=True,qualification='NOT_RUN')
    target = out/'post-write-verification.json'
    target.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status=report['status'],path=str(target),bindings=len(bindings),mirrors=mirrors)),flush=True)


if __name__ == '__main__':
    main()
