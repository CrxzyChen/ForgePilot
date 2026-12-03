"""Record the reproduced preload fix and exact scoped source readmission."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
CONFIG='docs/testing/R16-P86-PRELOAD-FAILURE-READMISSION.json'


def read(p):
    return json.loads((ROOT/p).read_text(encoding='utf8'))


def sha(p):
    with (ROOT/p).open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


def write(p,d):
    (ROOT/p).write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


def main():
    result_path=Path(sys.argv[1]).resolve()
    assert result_path.is_relative_to(ROOT/'artifacts/engine-functional/R16/P86-01')
    result,policy=read(result_path),read(CONFIG)
    assert result['status']=='PASS' and result['measurementVersion']==policy['identity']
    assert [c['id'] for c in result['cases']]==policy['caseIds']
    assert all(c['status']=='PASS' for c in result['cases'])
    assert not result['changedInputs'] and not result['failures'] and not result['skips']
    assert not result['formalAdmission'] and result['qualification']=='NOT_RUN'
    assert all(c['status']=='PASS' for c in result['rejectionControls']) and len(result['rejectionControls'])==4
    assert set(p['source'] for p in result['projections'])=={str((ROOT/policy['source']).resolve())}
    assert sha(policy['source'])==policy['currentSha256']
    current=read(policy['currentOwnership'])
    for p,h in current['hashes'].items():
        assert sha(p)==h,p
    for p,h in current['artifactHashes'].items():
        assert sha(p)==h,p
    # The readmission just checked the complete immutable evidence closure.
    # Administrative writes below may only target files absent from that closure.
    paths=['docs/design/R16-IMPLEMENTATION-STATUS.json','docs/testing/ENGINE-FUNCTIONAL-SOURCE-CURRENCY.json',
           'docs/testing/R16-REMAINING-ACCEPTANCE.json','docs/design/ENGINE-FUNCTIONAL-PLAN.json',
           'docs/rounds/ROUND-16-GAME-UI-AUDIO.md','docs/ENGINE-FRAMEWORK-WORKFLOW.md']
    assert not set(str((ROOT/p).resolve()) for p in paths)&set(result['hashes'])
    out=Path(tempfile.mkdtemp(prefix='record-preload-',dir=ROOT/'artifacts/engine-functional/R16/P86-01'))
    before={}
    for i,p in enumerate(paths):
        snapshot=out/('before-'+str(i)+Path(p).suffix)
        snapshot.write_bytes((ROOT/p).read_bytes())
        before[p]=dict(snapshot=str(snapshot),sha256=sha(snapshot))
    status,currency,remaining,plan=map(read,paths[:4])
    old_plan=copy.deepcopy(plan)
    tasks={t['id']:t for r in plan['rounds'] for t in r['tasks']}
    assert plan['accepted']==33 and tasks['P85-02']['status']=='ACTIVE'
    assert tasks['P86-01']['status']=='PLANNED' and tasks['P86-01']['runner']==policy['previousRunner']
    assert not tasks['P86-01']['evidence'] and all(c['status']=='NOT_RUN' for c in tasks['P86-01']['cases'])
    tasks['P86-01']['runner']=policy['runner']
    key='preloadUiSubscriptionFailureOwnership'
    assert key not in status and key not in currency
    entry=dict(identity='r16-preload-ui-subscription-failure-fix/1',status='REPRODUCED_ERROR_PATH_LEAK_FIXED_SUCCESSFUL_LONG_RSS_CAUSE_UNRESOLVED',
        contract='docs/testing/R16-UI-SUBSCRIPTION-FAILURE-OWNERSHIP.json',source=policy['source'],
        baseline=policy['baseline'],baselineVector=['PASS','PASS','FAIL','FAIL','FAIL'],
        current=policy['currentOwnership'],currentVector=['PASS']*5,
        baselineSingleFailureListeners=1,baselineThirtyFailureListeners=30,baselineLateCallbackCount=1,
        currentSingleFailureListeners=0,currentThirtyFailureListeners=0,currentLateCallbackCount=0,
        successfulPublicationAndAcknowledgementPreserved=True,errorPropagationPreserved=True,
        freshTypecheck='PASS node node_modules/typescript/bin/tsc --noEmit',
        targetedLint='PASS node node_modules/oxlint/bin/oxlint studio/electron/preload.ts scripts/engine/check-r16-ui-subscription-failure-ownership.ts',
        integrationReadmission=result_path.relative_to(ROOT).as_posix(),readmissionContract=CONFIG,
        readmissionCases=4,sourceBindings=len(result['hashes']),readmissionRejectedUnknownChanges=4,
        declaredSourceDelta='Exact preload await-watch try/catch cleanup only; all original raw artifacts remain byte-identical. Fresh whole-preload Electron controls execute normal publication/ack/unsubscribe and all failed-watch paths. Previous six-window Studio bundle did not execute after this patch; its numerical timings are not newly qualified.',
        historicalWholePlanningCheck=dict(status='FAIL',receipt='artifacts/engine-functional-planning/run-Za4mUl/result.json',reason='P69-01 sdk/game-sdk/game-sdk.d.ts hash is stale; zero planning cases completed'),
        oldNativeUiDeliveryRegression=dict(status='NOT_RUN_STALE_PRECONDITION',command='node scripts/engine/check-r16-ui2-electron-delivery.ts',
            reason='Original Cargo.toml precondition expects48bd207fc8dfdab125c641883cb9e3284226e354a8b5c21aa0697299380bec57; current0b63c080fa3d3f53e490521d9dd8c8e1f68c43fa901c0b4f85b7e2e9d5c9d488. Original three controls never execute and are not counted PASS.'),
        historicalMemoryCause='UNRESOLVED_NOT_ESTABLISHED_BY_ERROR_PATH_FIX',historicalWindowCause='UNEXPLAINED',
        wholeMeasurementNeutrality='INCOMPLETE',physicalSecondOutput='DEFERRED_NOT_RUN',qualification='NOT_RUN',formalAdmission=False,
        formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;P86-01PLANNED',
        next='Continue source-bound attribution of successful-path renderer live owners using the existing pair3 memory data. The watch-transport error leak is fixed, but not proven to occur in the long successful workload. Avoid repeating unchanged long collections or deriving a numeric allowance from their maxima. Physical second output stays deferred; no hardware prompting.',
        sdkProtocolCriteriaBudgetCountsOrDependenciesChanged=False,installationPublicationSystemSettingsOrActiveClientRestart=False)
    status[key]=currency[key]=entry
    status['next']=entry['next']
    for c in remaining['cases']:
        if c['id'] in policy['caseIds'] or c['id']=='P86-02-C2':
            c.setdefault('diagnosticPointers',[]).append(dict(source=paths[0],pointer='/'+key,kind='inline'))
    for p,d in zip(paths[:4],[status,currency,remaining,plan]):
        write(p,d)
    note=('\n2026-10-10 源码复现并修复一处真实异常路径泄露：preload.subscribeNativeUi先注册IPC监听，再await watch；invoke抛错原来跳过清理。真实隔离Electron基线2PASS/3FAIL，一次异常残留1监听、30次并发异常残留30监听，失败后迟到发布调用旧回调1次。现try/catch移除监听并原样抛出错误，原五控制全部PASS、三项残留变为0；成功订阅/发布/ACK/取消不变，类型检查和定向lint通过。此缺陷不证明历史成功长测发生同类异常，不解释全部RSS增长。P86 v4仅对此一文件的精确可逆异常清理作限定准入，并绑定五项新真实IPC证据；旧窗口/截图/设备原件不变，未宣称旧Studio整包在修改后重新执行或继承性能资格。53660项实际绑定数量以result为准，四项集成仍支持PASS、原案例/依赖未提升。完整规划检查因P69-01 SDK声明旧hash FAIL，旧ui2-electron-delivery因Cargo.toml旧前置hash无法执行，原3控制不计PASS；以上限制保留。第二物理输出仍暂缓，正式33/48、R16 3/6，完整内存归因与数值资格未完成。状态见preloadUiSubscriptionFailureOwnership；证据：`'+result_path.relative_to(ROOT).as_posix()+'`。\n')
    note=note.replace('53660项实际绑定数量以result为准',str(len(result['hashes']))+'项源/证据绑定')
    for p in paths[4:]:
        first,_,rest=(ROOT/p).read_text(encoding='utf8').partition('\n')
        (ROOT/p).write_text(first+'\n'+note+'\n'+rest,encoding='utf8')
    for p in paths[:2]:
        old=json.loads(Path(before[p]['snapshot']).read_text(encoding='utf8'))
        now=read(p)
        assert set(now)-set(old)=={key}
        assert all(now[k]==v for k,v in old.items() if not (p==paths[0] and k=='next'))
    expected_plan=copy.deepcopy(old_plan)
    next(t for r in expected_plan['rounds'] for t in r['tasks'] if t['id']=='P86-01')['runner']=policy['runner']
    assert read(paths[3])==expected_plan
    old_remaining=json.loads(Path(before[paths[2]]['snapshot']).read_text(encoding='utf8'))
    for old,new in zip(old_remaining['cases'],remaining['cases']):
        expected=copy.deepcopy(old)
        if old['id'] in policy['caseIds'] or old['id']=='P86-02-C2':
            expected.setdefault('diagnosticPointers',[]).append(dict(source=paths[0],pointer='/'+key,kind='inline'))
        assert new==expected
    mirrors=0
    for mirror in (ROOT/'public/engine-functional').rglob('*'):
        if mirror.is_file():
            source=ROOT/mirror.relative_to(ROOT/'public/engine-functional')
            if source.is_file():
                mirror.write_bytes(source.read_bytes());assert sha(mirror)==sha(source);mirrors+=1
    assert mirrors==27
    assert sha(policy['source'])==policy['currentSha256']
    report=dict(status='PASS_ERROR_PATH_FIX_RECORDED_NO_NUMERIC_OR_FORMAL_ACCEPTANCE',entry=entry,beforeDocuments=before,
        afterDocuments={p:sha(p) for p in paths},readmissionReceipt=str(result_path),readmissionReceiptSha256=sha(result_path),
        mirrors=mirrors,oldEntriesOriginalCasesCountsStatusesAndDependenciesPreserved=True,qualification='NOT_RUN')
    target=out/'post-write-verification.json'
    target.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status=report['status'],path=str(target),mirrors=mirrors,sourceBindings=entry['sourceBindings'])),flush=True)


if __name__=='__main__':
    main()
