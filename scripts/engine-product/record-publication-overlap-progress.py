"""Keep the promising isolated overlap experiment separate from production qualification."""
import concurrent.futures
import functools
import hashlib
import json
import os
import pathlib
import tempfile

root=pathlib.Path.cwd();read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
key=lambda p:os.path.normcase(os.path.abspath(p))
@functools.lru_cache(maxsize=None)
def digest(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
sha=lambda p:digest(key(p));hashes={};archives={}
def include(p):hashes[str(p)]=sha(p)
for name in ['publication-overlap-before-y4gcwsei','publication-overlap-small-ring-oo0emwyh']:
    path=root/f'artifacts/engine-product/N08/{name}/result.json'
    for r in read(path)['sources']:
        assert sha(r['snapshot'])==r['sha256'];archives[(key(r['source']),r['sha256'])]=r['snapshot'];include(r['snapshot'])
    include(path)
first=root/'artifacts/engine-product/N08/check-publication-overlap-prototype-first.mjs'
archives[(key(root/'scripts/engine-product/check-publication-overlap-prototype.mjs'),sha(first))]=str(first);include(first)
def bind(mapping):
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:list(pool.map(sha,[p for p in mapping if pathlib.Path(p).exists()]))
    for p,h in mapping.items():
        if pathlib.Path(p).exists() and sha(p)==h:include(p)
        else:
            archived=archives.get((key(p),h));assert archived and sha(archived)==h,(p,h);include(archived)
previous='artifacts/engine-product/N08/projection-source-reads-progress-bctj2ta4/result.json'
prior=read(previous);bind(prior['hashes']);include(previous)
gates=[]
for task,run,statuses in [
    ('publication-overlap-owner','run-e5S0C2',['PASS']*3),
    ('publication-overlap-owner','run-QeBbb9',['PASS']*3),
    ('input-composed-marker','run-vtwlve',['FAIL']),
    ('input-composed-marker','run-rq2pyZ',['FAIL']),
]:
    path=root/f'artifacts/engine-functional/N08/{task}/{run}/result.json';g=read(path)
    assert [c['status'] for c in g['cases']]==statuses and g['skips']==g['changedInputs']==[]
    assert len(g['failures'])==statuses.count('FAIL')
    bind(g['hashes']);bind(g.get('artifactHashes',{}));include(path)
    gates.append(dict(path=str(path),status=g['status'],cases=g['cases']))
windows=[]
for folder,overwritten in [('input-composed-marker-prepared-qfEBJV/capture-5wDQGu',9612),('input-composed-marker-prepared-SdCtae/capture-HHUwkB',0)]:
    path=root/'artifacts/engine-product/N08'/folder;r=read(path/'result.json');trace=read(path/'schedule-timeline.json');ledger=read(path/'ledger.json')
    assert r['status']=='FAIL' and r['cleanupExit']==dict(code=0,signal=None) and not r.get('forcedCleanup')
    assert r['warmup']['tick']>=600 and r['warmup']['drained'] and r['warmupRuntime']['status']=='running'
    assert trace['overwritten']==overwritten and trace['frozenAtOverload']
    assert ledger['finalCount']==1 and ledger['report']['status']==ledger['report']['completionClock']['status']=='COMPLETE'
    assert ledger['report']['omitted']==ledger['report']['completionClock']['omitted']==0
    accepted=[i for i in r['inputs'] if i.get('accepted')]
    assert len(accepted)==len(r['inputs']) and all(i['accepted']['visible'] for i in accepted)
    windows.append(dict(raw=str(path/'result.json'),warmup=r['warmup'],overload=r['failedRuntime']['hostScheduleOverload'],inputs=len(accepted),inputUpperBoundsMs=[i['upperBoundMs'] for i in accepted],traceRows=trace['seen'],overwritten=overwritten))
analysis_path=root/'artifacts/engine-product/N08/input-composed-marker-prepared-SdCtae/capture-HHUwkB/publication-overlap-analysis.json'
analysis=read(analysis_path);assert analysis['rows']==11703 and analysis['overwritten']==0 and len(analysis['negativeControls'])==5
assert analysis['observedCommittedPublications']==651 and analysis['unobservedTailAfterTraceFreeze']==[652]
assert len(analysis['noRequestPermits'])==1 and analysis['afterNextDispatch']==648 and analysis['positiveApproximateOverlap']==641
bind(analysis['hashes']);include(analysis_path)
for name in ['studio-engine-profile-prepared-u1QQQq','input-composed-marker-prepared-qfEBJV','studio-engine-profile-prepared-qYD7ec','input-composed-marker-prepared-SdCtae']:
    path=root/f'artifacts/engine-product/N08/{name}/prepared.json';r=read(path)
    for field in ['sourceHashes','artifactHashes','projectHashes']:bind(r[field])
    include(path)
for p in (root/'artifacts/engine-product/N08').glob('publication-overlap-*.log'):include(p)
for name in ['analyze-publication-overlap-first.py','analyze-publication-overlap-second.py']:include(root/'artifacts/engine-product/N08'/name)
for name in ['types','lint-large']:
    assert not (root/f'artifacts/engine-product/N08/publication-overlap-{name}.log').read_text(encoding='utf8').strip()
for p in ['scripts/engine-product/deferred-publication-prototype.ts','scripts/engine-product/check-publication-overlap-prototype.mjs',
          'scripts/engine-product/prepare-publication-overlap-prototype.mjs','scripts/engine-product/analyze-publication-overlap.py',
          'docs/development/contracts/N08-PUBLICATION-OVERLAP-PROTOTYPE.json']:
    include(root/p)
production=read(root/'artifacts/engine-product/N08/publication-overlap-before-y4gcwsei/result.json')['sources']
for r in production:assert sha(r['source'])==r['sha256']
include(__file__)
record=dict(identity='n08-publication-overlap-progress/1',status='ISOLATED_PROTOTYPE_WARMUP_AND_OVERLAP_OBSERVED_INPUT_QUALIFICATION_FAILED',qualification='NOT_RUN',previous=previous,
    gates=gates,windows=windows,analysis=str(analysis_path),productionUnchanged=production,supersededMutableArtifacts=prior['supersededMutableArtifacts'],
    findings='Isolated ordinary app queues one complete already admitted scheduled-Tick summary, dispatches the next permitted Worker request then drains it; control publications/stop/fallback also drain. Shared scheduler and production files unchanged. Deterministic owner checks deliver450values/900reliable test events without coalescing and cover timer/drain/error/reentrancy. Both actual ordinary windows pass600Tick warmup and drain,then fail during input:Tick765with7visible samples andTick652with2. Full second trace11703rows/zerooverwrites observes651committed publications;648publishafterthenextrequestpost,641have>=0.1msapproximate overlap withnextnative request. SameTick121..130permitP50=12.8406ms,P95=14.7224ms;enqueueP50=.03ms is not actual publish cost. These results justify production integration/lifecycle work,not completion.',
    failures=['First4096row diagnostic overwrote9612prefix rows after reaching765Ticks. Original data retained and not treated as complete overlap coverage. Larger131072row isolated ring (6MiB) preserves the second whole window; game/port/slot/scheduler budgets unchanged.',
      'First analyzer assumed permit+1equalsTick and failed after pause; second incorrectly required all permits to execute and failed on one no-request permit. Both source versions and second failure log retained. Actual epoch remains1;permit609nearwarmuppausecontainsnonewrequest. Final analyzer uniquely pairs each executed permit by containment,checksoneuseandall651continuouscommits,andseparatelyrecordsunusedpermit.',
      'First owner checker lint rejected let-before-assignment; archived source,changed toconst,andcurrent checker/type/lint passed.',
      'Both complete input gates fail:only7and2of120samples,upperbounds322.22–341.00msand310.30–336.08ms. Original100ms overload protection triggers;no claimed input or sustained profile pass.'],
    next='Implement the demonstrated overlap mechanism in the ordinary production control path with explicit bounded ownership and lifecycle/failure integration checks. Preserve one authoritative Tick in flight,all reliable publications,full numeric admission,stop/pause/save/restore/world-generation barriers. Investigate remaining input command/observer overhead and overload after warmup. Do not keep a diagnostic-only fast path as the deliverable.',
    limitations=['Prototype is not production integration. Real window lifecycle/failure/save/restore and cross-preset checks remain outstanding before adoption.',
      'The overload trace freezes before final pending publication drain;Tick652delivery is unobserved in this trace and is not counted. Complete world ledger is separately verified.',
      'Main/Worker overlap uses timeOrigin conversion,not hardware clock calibration or exclusive CPU attribution. Input upper bounds include command and observation costs.',
      'N08-02allacceptanceNOT_RUN;20/27unchanged. Listening user-deferred and elevated heap terminal unavailable. No install/publication/client replacement.'],hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('publication-overlap-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='publication-overlap-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8');task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('隔离普通构建验证单槽发布与下一原生请求重叠：两轮均完成600Tick热身和暂停排空，随后在Tick765/652过载，分别仅7/2个可见输入样本且上界超过100ms。第二轮11703行无覆盖，651次已提交发布可观察，648次在下一请求发出后发布，641次有至少0.1ms近似时间重叠；Tick121–130调度P50=12.8406ms、P95=14.7224ms。原4096环覆盖、分析器错误许可-Tick假设和未执行许可均保留并修正。生产控制与共用调度源码未变，原型尚不能算集成交付或性能资格。')
task['implementation']['remaining'][0]='优先将已实测有效的单槽发布重叠机制集成普通生产控制路径，并补齐暂停/停止/保存恢复/失败/代次/可靠事件与容量检查，不能停留诊断专用快路径。隔离原型已两次完成600热身，但Tick765/652过载、仅7/2输入样本且观测上界约310–341ms，完整120输入及100ms预算仍失败。保持一Tick权威在途、完整准入、不丢发布和所有原预算，继续定位输入命令/观测开销。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes)),ensure_ascii=True))
