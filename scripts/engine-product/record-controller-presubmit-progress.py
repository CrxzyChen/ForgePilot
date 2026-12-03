"""Bind two coarse diagnostics and the uninstalled endpoint-products trial."""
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
    p=bind(p);r=read(p)
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for file,h in r.get(key,{}).items():bind(file,h)
    return r
def gate(task,run):
    p=root/'artifacts/engine-functional/N08'/task/run/'result.json';g=bound(p)
    assert g['status']=='PASS' and len(g['cases'])==1 and g['cases'][0]['status']=='PASS'
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    return str(p)

diagnostics=[]
for folder,name,run,count,controls in (
    ('input-capture-page-prepared-kX7Xrx/capture-zMZcQ4','controller-presubmit','run-TcPk4W',159,6),
    ('input-capture-page-prepared-oMqgZo/capture-bf509M','controller-demand-phases','run-oXInLF',153,8),
):
    p=base/folder;a=bound(p/(name+'-analysis.json'));r=bound(p/'result.json');bound(p.parent/'prepared.json')
    gp=gate('current-presentation-queue',run)
    assert a['candidates']==count and len(a['negativeControls'])==controls and a['originalControls']==dict(input=5,causal=6,schedules=8,alignment=6)
    assert not a['incomplete'] and r['retirement']==dict(checked=13,alive=[]) and r['exit']==dict(code=0,signal=None)
    assert len(r['inputs'])==120 and r['presentationInputTrace']['overflow']==0 and a['rows']<=32768
    for record in a['records']:
        assert abs(sum(record['phases'].values())-record['totalMs'])<.00001
        if 'demand' in record:assert abs(sum(record['demand'].values())-record['phases']['controller-demand-palette-bounds'])<.00001
    diagnostics.append(dict(gate=gp,raw=str(p/'result.json'),analysis=str(p/(name+'-analysis.json')),rows=a['rows'],candidates=count,groups=a['groups'],input=a['input'],inputBudget=a['inputBudget'],incomplete=a['incomplete'],controls=dict(new=controls,original=a['originalControls']),retirement=r['retirement']))
local=bound(base/'bounds-endpoint-check-2adyCK/analysis.json');local_gate=gate('bounds-endpoint-products','run-9UzOUr')
assert local['decision']=='REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED' and 0<local['reduction']<.10 and local['productionChanged'] is False
assert local['verify']==dict(cases=1238,rejected=29,fullFrames=10,actors=32,parts=4,boundsPerFrame=128,detached=True)
bind(local['candidate'],local['candidateSha256'])
contracts={}
for name in ('N08-CONTROLLER-PRESUBMIT.json','N08-CONTROLLER-DEMAND-PHASES.json','N08-BOUNDS-ENDPOINT-PRODUCTS.json'):
    spec=bound(root/'docs/development/contracts'/name);contracts[name]=spec
    for row in spec.get('sources',[]):bind(row['path'],row['sha256'])
spec=contracts['N08-BOUNDS-ENDPOINT-PRODUCTS.json'];bind(spec['source'],spec['sourceSha256']);bind(spec['snapshot'],spec['sourceSha256'])
for name in ('controller-presubmit.mjs','controller-demand-phases.mjs','analyze-controller-presubmit.py','analyze-controller-demand-phases.py','check-bounds-endpoint-products.mjs'):
    bind(root/'scripts/engine-product'/name)
for pattern in ('controller-presubmit-*.log','controller-demand-phases-*.log','bounds-endpoint-*.log'):
    for p in base.glob(pattern):
        if p.name!='controller-presubmit-progress-record.log':bind(p)
for name in ('controller-presubmit-lint.log','controller-demand-phases-lint.log','bounds-endpoint-lint.log'):
    assert not (base/name).read_text().strip()
bind(__file__)
record=dict(identity='n08-controller-presubmit-progress/1',status='COARSE_CONTROLLER_STAGES_MEASURED_ENDPOINT_TRIAL_REJECTED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    diagnostics=diagnostics,localTrial=dict(gate=local_gate,**local),productionChanged=False,productionSource=spec['source'],productionSha256=spec['sourceSha256'],productionSources=contracts['N08-CONTROLLER-DEMAND-PHASES.json']['sources'],
    findings=['First159controller submissions have13disjoint phases and20803scalarrows; second153have additional5nested demandphases and22856rows. Both preserve32768capacity,120inputs,13retirement and existing25input/causal/schedule/alignment negativecontrols, plus6and8newphasecontrols. No missing candidate or subsequent-fence boundaries in these captures.',
      'Firsttask4candidate-to-submitmean7.43696ms: demand2.21087ms,resource-camera1.16304ms,deformation1.02826ms,gather-certificate1.17826ms,fenceconstructionflush0.04130ms. Means on the same cohort can be added; separateP95s cannot.',
      'Secondtask4mean7.35932ms splits demand intoadmission0.08814,palette0.74915,bounds0.57966,visibility0.85593,return0.00169ms. No single multi-millisecond CPU call dominates. These are wall intervals including nativewaiting,GC andpreemption, not CPU instruction cost.',
      'Endpoint-product candidate preserves per-axis corner order, everyvalidation, exactsum/magnitude/minmax expansion and jointCornerTransforms.1238numeric/errorcases(29rejects),10actual32actor4skinframes×128bounds anddetachment pass. Completepalette+bounds21alternating Electron rounds median1.06→1.00ms,5.66percentgainbelowfrozen10percentthreshold. Candidate never installed; originalsource exactSHA preserved.',
      'DiagnosticinputP9595.8145/98.5619ms are recorded separately from ordinary qualification. Existing adopted image/palette optimizations remain. No new flicker claim or change to RAF-only/0and4ms/synchronizedpreservedcontext.'],
    next='Continue with coarse attribution of deformation and certificate native submission (~2.2ms in firsttask4cohort), distinguishing argument preparation and actual GL calls; preserve outputvalidation and ownership. Do not retry small boundsproduct, prior matrix/queue/cache candidates without new evidence. Completeframe and ordinaryinputqualification remain open.',
    limitations=['A1/A2/A3remainNOT_RUN. Two instrumented mixed windows cannot prove fullpresets/DPI/sustainedframe or physicaldisplay qualification.',
      'Local exactnumeric gain belowretentionthreshold is intentionally rejected. No actualGameScene/ordinarycandidate run is claimed or required for this uninstalled rejectedcandidate.',
      'Listening and privilegedWindowsheap deferrals remain unchanged; no installation/publication.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='controller-presubmit-progress-',dir=base));result=out/'result.json'
result.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('controller-presubmit-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成动画提交前粗粒度159/153候选两轮：20803/22856标量均低于32768限额，13主阶段/5嵌套阶段守恒，原25控制+新6/8控制、各120输入/13回收通过。第一task4提交前平均7.437ms中需求姿态边界2.211ms、资源相机1.163ms、变形1.028ms、收集校验证书1.178ms、栅栏flush0.041ms；第二需求细分准入0.088/姿态0.749/边界0.580/可见测试0.856ms，非单一大CPU调用。诊断输入P9595.8145/98.5619ms保留，不作普通资格。边界端点乘积复用候选1238精确数值错误(29拒绝)/10实际32角色4部件128边界帧通过，但21交替轮完整姿态+边界中位1.06→1.00ms仅改善5.66%，低于事前10%门槛，未安装；原生产及防闪烁路径SHA不变，N08验收未推进。')
task['implementation']['remaining'][0]='保持已采用图片/palette和防闪烁路径；提交前7.3ms已拆为需求姿态/可见性分散计算及约2.2ms变形+校验证书提交，下一步粗粒度区分图形提交参数准备与实际GL调用等待，保留完整数值校验、预算和所有权。端点乘积候选完整工作仅5.66%收益已拒绝，旧矩阵/队列/缓存失败不重复采用。继续完整帧/普通输入和各档案资格；A1/A2/A3仍NOT_RUN，N06/N08-01暂缓不变。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(result),bindings=len(hashes),productionChanged=False,candidateDecision=local['decision'])))
