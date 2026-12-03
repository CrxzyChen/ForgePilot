"""Retain rejected sampled clocks and bind current target-frame wall costs."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
archive=Path(tempfile.mkdtemp(prefix='target-preparation-plan-before-',dir=base));aliases={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        source=(root/prefix/name).resolve();target=archive/prefix/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target);aliases[str(source)]=str(target)
ordinary_bind=bind
def bind(path,expected=None):return ordinary_bind(aliases.get(str(Path(path).resolve()),path),expected)
previous=bound(base/'host-permit-final-verification.json')
contracts=[]
for name in ['N08-PREPARATION-CPU-STACKS.json','N08-TARGET-PREPARATION-COSTS.json']:
    p=root/'docs/development/contracts'/name;c=bound(p)
    for row in c['sources']:bind(row['path'],row['sha256'])
    correction=c['preCollectionCorrection'];bind(correction['previous'],correction['sha256']);contracts.append(str(p))
failedgatepath=root/'artifacts/engine-functional/N08/preparation-cpu-stacks/run-4mvBXk/result.json';failedgate=bound(failedgatepath)
assert failedgate['status']=='FAIL' and len(failedgate['failures'])==1 and not failedgate['skips'] and not failedgate['changedInputs']
failedfolder=base/'input-capture-page-prepared-owRoIb/capture-UTFQF3';failed=bound(failedfolder/'result.json')
assert failed['status']=='FAIL' and len(failed['inputs'])==20 and failed['cleanupExit']==dict(code=0,signal=None)
profile=bound(failedfolder/'preparation-cpu-profile.json');seal=bound(failedfolder/'preparation-cpu-result.json');browserseal=bound(failedfolder/'browser-task-result.json')
bind(failedfolder/'browser-task-trace.json');bind(failedfolder/'gl-native-marks.json')
assert seal['status']=='FAIL' and seal['failures']==['NEGATIVE_OR_INVALID_DELTA']
assert browserseal['status']=='SEALED' and not browserseal['dataLossOccurred']
negative=[dict(index=i,deltaUs=d)for i,d in enumerate(profile['timeDeltas'])if d<0]
assert len(negative)==76 and len(profile['samples'])==len(profile['timeDeltas'])==9680
nodes={n['id']:n for n in profile['nodes']};mark_samples=sum(nodes[i]['callFrame']['functionName']=='mark'for i in profile['samples'])
gatepath=root/'artifacts/engine-functional/N08/target-preparation-costs/run-zNhDAn/result.json';g=gate(gatepath)
folder=base/'input-capture-page-prepared-8UkNsn/capture-8C6vic';raw=bound(folder/'result.json')
assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized'] and raw['inputSummary']['budget']=='PASS'
assert not (folder/'browser-task-trace.json').exists() and not (folder/'preparation-cpu-profile.json').exists()
costpath=Path(raw['targetPreparationCosts']['path']);costs=read(bind(costpath))
assert len(costs)==raw['targetPreparationCosts']['rows']==96
reports={}
for name,count in [('target-preparation-analysis',7),('input-latency-analysis',5),('input-publication-gate-analysis',8),('current-presentation-queue-analysis',6),('presentation-instances-analysis',10)]:
    p=folder/(name+'.json');r=bound(p);assert len(r['negativeControls'])==count;reports[name]=str(p)
queue=read(reports['current-presentation-queue-analysis']);assert len(queue['queueNegativeControls'])==8
a=read(reports['target-preparation-analysis']);assert a['status']=='UNIQUE_TARGET_TICKS_WITH_EXPLICIT_UNMATCHED' and a['matched']==18
assert [r['index']for r in a['unmatched']]==[7,16] and all(r['reason']=='ambiguous-completed-tick' and r['candidates']==2 for r in a['unmatched'])
assert len(a['unusedCostRows'])==78
for pattern in ['*preparation-cpu*.mjs','*target-preparation*.mjs','*target-preparation*.py']:
    for p in (root/'scripts/engine-product').glob(pattern):bind(p)
for prefix in ['preparation-cpu','target-preparation']:
    for p in base.glob(prefix+'-*.log'):
        if not any(x in p.name for x in ['record','sync','planning','verification']):bind(p)
bind(__file__)
bind(base/'target-preparation-record-array-failure.log')
record=dict(identity='n08-target-preparation-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='TARGET_RESOURCE_PREPARATION_LOCALIZED_SAMPLED_CLOCK_REJECTED',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(base/'host-permit-final-verification.json'),historicalDocumentBindings=aliases,contracts=contracts,gate=str(gatepath),raw=str(folder/'result.json'),analyses=reports,
    measured=dict(matchedTargets=18,unmatched=a['unmatched'],completedCostRows=96,unusedCostRows=78,elapsed=a['elapsed'],summary=a['summary'],full120input=raw['inputSummary']),
    validation=dict(realInputs=120,normalRetirements=13,targetAssociationControls=7,originalPixelControls=5,originalPublicationControls=8,originalScalarControls=6,originalQueueControls=8,originalInstanceControls=10,totalNegativeControls=44),
    failedSampling=dict(gate=str(failedgatepath),raw=str(failedfolder/'result.json'),profile=str(failedfolder/'preparation-cpu-profile.json'),samples=9680,negativeDeltas=negative,markSampleCount=mark_samples,cleanupExit=failed['cleanupExit'],allOwnedProcessRetirement='NOT_RECORDED_IN_FAILED_CAPTURE',weightedCpuAnalysis='NOT_RUN_INVALID_CLOCK',interpretation='Raw sample counts only describe this invalid diagnostic; no time weighting or production hotspot claim. No clipped deltas, resampling or threshold relaxation.'),
    retainedToolFailures=[dict(log=str(base/'target-preparation-build-failure.log'),reason='Ambiguous derivation insertion anchor rejected before build writes; replaced with explicit statement boundary.'),dict(log=str(base/'target-preparation-lint-failure.log'),reason='Unused valid-profile analyser array-constructor lint failed; explicit Array.from lengths fixed, targeted lint subsequently passed.')],
    findings=['Existing wall-cost observer, browser/native trace and CPU sampler disabled: first20 input targets18 uniquely matched; two duplicate completedTick identities excluded explicitly,78other cost rows unused.',
      'Target active preparation mean12.816667ms: resources_camera5.694444ms(44.43%),shadow_caster_prepare2.311111ms,main_draw2.533333ms,visibility_prepare1.333333ms,shadow_prepare_submit0.688889ms. These exclusive phases conserve total.',
      'Overlapping subcost model_matrix1.977778ms,animation_binding1.588889ms,selected_output_acquire0.922222ms. Do not add subcosts to phase total or treat them as exact CPU.',
      'Full120 diagnostic inputP9589.8981ms,max94.8548ms and13normalretirements pass; no cross-run speedup claimed. No production source changed or retarget cache promoted.',
      'Next focus the5.694444ms resource/camera phase via bounded existing observer subscopes: allocation/validation/controller demand and output acquisition. Keep exact target identities and separate canceled work; avoid combined CPU profiler/native mark overhead.'],
    limitations=['Samples remain diagnostic, not full16.7msframe/60Hz/60minute/multidevice qualification.','Wall phase values include native/driver/GC/preemption and instrumentation; this run has no GC/browser trace and does not distinguish them internally.','No new human no-flicker acceptance; unchanged RAF-only/preserved buffer/synchronized context and one-input replacement.','N08-02 A1/A2/A3 remain NOT_RUN; prior failures,131Rustignores,listening and privileged heap deferrals retained.'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='target-preparation-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8')as f:json.dump(record,f,ensure_ascii=False,indent=2);f.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('继续定位提交后准备：首次叠加CPU采样/浏览器轨迹在前20输入取得9680样本但76个负时间差，按冻结门槛FAIL保留，未裁剪/加权或补采样；清理exit0但失败窗口未记录完整13进程退休，不冒称通过。改用现有有界墙钟分段计时，关闭浏览器/原生标记和CPU采样，完整120输入PNG、13正常进程退出通过，诊断P95=89.8981ms/max=94.8548ms。前20目标帧18唯一匹配，Tick662/718各两条完成记录的2输入明确排除；96完成成本行中78其他行不用。目标准备均值12.816667ms，其中资源相机5.694444ms占44.43%、阴影投射物2.311111ms、主绘制2.533333ms、可见性1.333333ms；重叠子项矩阵1.977778ms/动画绑定1.588889ms/输出获取0.922222ms，不与阶段相加。原5像素/8发布/6标量/8队列/10实例及7新增关联负控共44通过；生产源与防闪烁设置未改，未声称普通性能改善。')
task['implementation']['remaining'][0]='将下一步范围集中到同目标帧资源/相机准备5.694444ms（18唯一目标、2同Tick歧义显式排除）的内部重复工作：复用现有有界分段观察器拆分资源维护、控制器需求/验证、输出获取；矩阵1.977778ms与动画绑定1.588889ms为重叠子项，不能相加或当CPU。避免叠加CPU采样和高频native标记（76负时间差失败已保留），实测确认重复成本后才做有界复用候选并验证完整输入。不得提前固定Tick；重定向候选仍隔离拒绝。保持RAF-only、preserveDrawingBuffer=true、desynchronized=false及一次替换防闪烁；N08-02 A1/A2/A3、完整性能资格及原试听/管理员堆采样边界不变。'
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
