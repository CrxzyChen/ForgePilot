"""Bind low-overhead callback alignment without upgrading product qualification."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={}
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with pathlib.Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p,h=None):
    p=pathlib.Path(p).resolve();actual=hashes.get(str(p)) or sha(p)
    assert h is None or h==actual,(str(p),h,actual)
    hashes[str(p)]=actual;return p
def bound(p):
    r=read(bind(p))
    for key in ('hashes','artifactHashes','sourceHashes','projectHashes'):
        for p,h in r.get(key,{}).items():bind(p,h)
    return r

folder=base/'input-capture-page-prepared-OnTsXX/capture-Br0ei8'
raw=bound(folder/'result.json');bound(folder.parent/'prepared.json')
gate_path=root/'artifacts/engine-functional/N08/current-presentation-queue/run-gS9qua/result.json'
gate=bound(gate_path)
assert gate['status']=='PASS' and len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS'
assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
assert len(raw['inputs'])==120 and raw['presentationInputTrace']['overflow']==0
inputs=bound(folder/'current-queue-input-validation.json')
queue=bound(folder/'current-presentation-queue-analysis.json')
draws=bound(folder/'retained-image-draw-gaps-v2.json')
alignment=bound(folder/'controller-raf-alignment.json')
assert len(inputs['negativeControls'])==5 and inputs['budget']=='PASS'
assert len(queue['negativeControls'])==6 and len(queue['queueNegativeControls'])==8
assert len(draws['negativeControls'])==6 and len(alignment['negativeControls'])==6
assert draws['draws']==700 and draws['pending']==138 and draws['successful']==562 and draws['publications']==502
assert draws['pendingCauses']=={'controller-output-fence-observed-pending':108,'new-controller-output-submitted':27,'previous-main-fence-observed-pending':3}
assert len(alignment['records'])==141 and not alignment['censored']
late=alignment['groups']["('task', 4)"]
assert late['count']==82 and late['statuses']=={'pending-at-next-raf':82}
spec=bound(root/'docs/development/contracts/N08-RETAINED-IMAGE-QUEUE.json')
for row in spec['sources']:bind(row['path'],row['sha256'])
for name in ('retained-image-queue.mjs','analyze-retained-image-draws.py','analyze-controller-raf-alignment.py','validate-current-queue-input.py'):
    bind(root/'scripts/engine-product'/name)
assert not (base/'retained-image-queue-lint.log').read_text().strip()
for p in base.glob('retained-image-queue-*.log'):
    if p.name!='retained-image-queue-progress-record.log':bind(p)
for name in ('retained-image-queue-anchor-failure-vps6vlhv','controller-raf-initial-boundary-oiz1xnwu','retained-image-draw-analysis-initial-ive7g5_f'):
    for p in (base/name).iterdir():
        if p.is_file():bind(p)
old=read(base/'retained-image-draw-analysis-initial-ive7g5_f/retained-image-draw-gaps.json')
old_script=root/'scripts/engine-product/analyze-retained-image-draws.py'
old_snapshot=base/'retained-image-draw-analysis-initial-ive7g5_f/analyze-retained-image-draws.py'
assert sha(old_snapshot)==old['hashes'][str(old_script)]
bind(folder/'retained-image-draw-gaps.json')
bind(__file__)
record=dict(identity='n08-retained-image-queue-progress/1',status='CURRENT_CALLBACK_GAPS_AND_CONTROLLER_ALIGNMENT_MEASURED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    gate=str(gate_path),raw=str(folder/'result.json'),input=inputs['upperBoundMs'],inputBudget=inputs['budget'],queue=queue['summary'],scheduleGroups=queue['queue']['groups'],readyToPublication=queue['queue']['preparedReadyToPublicationMs'],
    draws={k:v for k,v in draws.items() if k not in ('hashes','callbacks','gaps')},alignment={k:v for k,v in alignment.items() if k not in ('hashes','records')},
    controls=dict(input=5,causal=6,schedules=8,draws=6,alignment=6),retirement=raw['retirement'],productionChanged=False,productionSources=spec['sources'],
    initialAnalysisSourceAlias=dict(originalPath=str(old_script),expectedSha256=old['hashes'][str(old_script)],snapshot=str(old_snapshot)),
    findings=['Current source scalar-only120input diagnosticP9595.0554ms,commitToPublicationP9535.8ms. This is a diagnostic window, not new ordinary qualification or a stable end-to-end improvement claim.',
      '700drawattempts include562successes and138pending. Allcallback cadenceP9521ms, successfulcallbackcadenceP9533.3ms. Of135gaps>25ms,133contain pendingattempts and134have newerTickdelivery.25ms is a descriptive group, not a replacement budget.',
      '138pendingattempts classify as108controllerfenceTIMEOUT,27newcontrollersubmissions and3previous-main-fenceTIMEOUT. No remaining unattributed pendingattempts in this trace. Observed pending does not prove GPU busy throughout the gap.',
      '141controllerfences have completeexistingcallback/readiness joins:27submittedinRAF,32intask0,82intask4. All82task4submissions remainpending atfollowingRAF;candidate-to-submitmean7.29756ms leavesmean1.24878ms untilfollowingRAF. This motivates coarse pre-submission attribution rather than another rejected polling-delay change.',
      'Ordinary source unchanged. Initialbuildadapter failed on old return lackingpresentationEpoch; exact failedscript/log preserved, then anchor corrected and missingRAFcandidate-start observation added. No product code changed.',
      'Firstalignmentanalysis assumed everytaskentry was captured; actualtrace startswithtask7 whosequeue/entry precededcapture. Initialboundary preserved with unknown delay; laterentries stillrequire19andknownqueue. This task producednocontrollerfence, so all141finalgroups haveknowncallbackkind.'],
    next='Measure the7.30ms candidate-start-to-controller-submission interval using coarse synchronous scopes on the current code, separating controller request/palette construction from output-pool planning/GL submission without1million tiny observers. Keep original validation,0/4ms,RAF-only,no-flicker context and rejected polling/overlap failures. Fullframe/GPU/presentation qualification still required.',
    limitations=['A1/A2/A3remainNOT_RUN; successfuldrawcallbacks are not OS/compositor/physicalpresents. Existingordinary95mswindows do not complete allpresets/DPI/sustainedframe qualification.',
      'Fenceinterval includes GPU,driver,browser andcallback scheduling. No inferred exact GPUcompletion or subtractingwaitsto claimavailable savings.',
      'N06listening/N08-01adminheap remain owner-deferred; no new installation or release.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='retained-image-queue-progress-',dir=base));result=out/'result.json'
result.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('retained-image-queue-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('当前图片/palette生产版本低开销标量120输入P9595.0554ms，提交到发布P9535.8ms；700绘制尝试562成功/138pending，全部回调间隔P9521ms、成功回调33.3ms。135个>25ms诊断分组间隔中133夹pending、134有新Tick；138pending归因108动画输出栅栏未就绪/27新动画提交/3上幅主栅栏。141动画栅栏完整配对：RAF27/task0为32/task4为82，后82项全部在下一RAF仍pending，候选到提交平均7.29756ms、提交后距下一RAF平均1.24878ms。5输入/6因果/8队列/6间隔/6对齐控制及13回收通过；不将栅栏观察墙钟当GPU执行时间。旧返回值适配构建失败和trace初始任务边界分析失败均保留并修正，无生产修改、不推进N08验收。')
task['implementation']['remaining'][0]='保持现有图片/palette优化与防闪烁0/4ms/RAF-only路径；最新标量诊断定位成功帧33ms间隔主要夹动画输出pending，task4候选提交前平均7.30ms且提交后距下一RAF仅1.25ms。下一步以粗粒度同步阶段拆控制器请求/palette构造和输出池规划/GL提交，避免119万微调用观察器负担；不重做已失败的定时器/重叠/缓存试验。完整帧、普通输入与各档案资格仍待验，A1/A2/A3仍NOT_RUN，N06/N08-01暂缓不变。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(result),bindings=len(hashes),controls=31,productionChanged=False)))
