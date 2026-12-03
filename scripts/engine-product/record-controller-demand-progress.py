"""Bind current demand/visibility partitions without claiming new optimization."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
archive=Path(tempfile.mkdtemp(prefix='controller-demand-plan-before-',dir=base));aliases={};oldhashes={}
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        source=(root/prefix/name).resolve();target=archive/prefix/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target);aliases[str(source)]=str(target);oldhashes[str(source)]=hashlib.sha256(target.read_bytes()).hexdigest()
ordinary_bind=bind
def bind(path,expected=None):
    key=str(Path(path).resolve())
    return ordinary_bind(aliases[key]if key in aliases and expected==oldhashes[key]else path,expected)
previouspath=base/'cancel-numeric-final-verification.json';previous=bound(previouspath)
assert previous['status']=='BENIGN_CANCELLATION_REUSE_PROMOTED_ORDINARY_INPUT_VERIFIED'
contracts=[]
for name in ['N08-CONTROLLER-DEMAND-PARTS.json','N08-CONTROLLER-VISIBILITY-PARTS.json','N08-CONTROLLER-VISIBILITY-ANALYSIS.json']:
    p=root/'docs/development/contracts'/name;c=bound(p)
    if isinstance(c['sources'],list):
        for row in c['sources']:bind(row['path'],row['sha256'])
    else:
        for path,digest in c['sources'].items():bind(path,digest)
    for path,digest in c.get('preCollectionCorrection',{}).get('evidence',{}).items():bind(path,digest)
    contracts.append(str(p))
captures=[]
for name,prepared,run,gateid,visibility in [
    ('controller-demand-parts','input-capture-page-prepared-cw5VTz','capture-SQ6n0T','run-gq88UH',False),
    ('controller-visibility-parts','input-capture-page-prepared-3DyaS9','capture-rWoZ8U','run-WCposu',True)]:
    folder=base/prepared/run;gp=root/'artifacts/engine-functional/N08'/name/gateid/'result.json';g=gate(gp);r=bound(folder/'result.json')
    assert r['status']=='PASS' and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[])and r['exit']==dict(code=0,signal=None)and not r.get('forcedCleanup')
    assert r['webglContext']['preserveDrawingBuffer']and not r['webglContext']['desynchronized']and r['inputSummary']['budget']=='PASS'
    reports={};checks=[('input-latency-analysis',5),('input-publication-gate-analysis',8),('current-presentation-queue-analysis',6),('presentation-instances-analysis',10),('target-resource-analysis',10),('controller-demand-analysis',5)]
    if visibility:checks.append(('controller-visibility-analysis',5))
    for report,count in checks:
        p=folder/(report+'.json');a=bound(p);assert len(a['negativeControls'])==count
        reports[report]=str(p)
    assert len(read(reports['current-presentation-queue-analysis'])['queueNegativeControls'])==8
    demand=read(reports['controller-demand-analysis']);assert demand['matched']==20 and not demand['unmatched']
    assert demand['status']=='ALL20_EXACT_INSTANCE_DEMAND_PARTITION'
    assert all(row['work']['model_matrices_prepared']<=128 for row in demand['rows'])
    entry=dict(gate=str(gp),raw=str(folder/'result.json'),input=r['inputSummary'],analyses=reports,demandParts=demand['demandParts'],cadenceRemainder=demand['demandCadenceRemainder'])
    if visibility:
        v=read(reports['controller-visibility-analysis']);assert v['matched']==20 and v['status']=='ALL20_EXACT_INSTANCE_VISIBILITY_PARTITION'
        entry.update(visibilityParts=v['visibilityParts'],visibilityRemainder=v['visibilityRemainder'])
    captures.append(entry)
for pattern in ['*controller-demand*.mjs','*controller-demand*.py','*controller-visibility*.mjs','*controller-visibility*.py']:
    for p in (root/'scripts/engine-product').glob(pattern):bind(p)
for prefix in ['controller-demand','controller-visibility']:
    for p in base.glob(prefix+'-*.log'):
        if not any(x in p.name for x in ['record','sync','planning','verification']):bind(p)
# Existing matrix admission evidence is read only as a prior hypothesis constraint,
# never as present-source acceptance or new current-window CPU measurements.
historical=base/'studio-engine-profile-prepared-MsWhCR/capture-D9DGzC/matrix-admission-part-analysis.json'
old=read(bind(historical));bind(base/'matrix-admission-part-analysis.log')
bind(__file__)
record=dict(identity='n08-controller-demand-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='CURRENT_DEMAND_AND_VISIBILITY_LOCALIZED',productionChanged=False,qualification='NOT_RUN',previousVerification=str(previouspath),historicalSourceBindings=aliases,contracts=contracts,captures=captures,
    validation=dict(realInputs=240,normalRetirements=26,negativeCheckExecutions=109,exactTargetInstances=40),
    findings=['Current first20 target instances: demand ownership0.005ms, request validation0.090ms, palette0.735ms, bounds0.540ms, visibility1.035ms, finalize0.005ms, remaining cadence/filter/observer0.055ms. Wall scopes, not GC or instruction CPU attribution.',
      'Second full120 window refines callback: resource0.035ms, main0.795ms, shadow0.185ms, callback/loop/observer residual0.060ms. Main includes first model-matrix resolution, shadow includes repeated resolution; do not label main entirely frustum or native wait.',
      'Both full120 runs retain original pixels and budget: P95=84.6592/86.4776ms,max=113.2763/92.4545ms; each13normalretirements. Fresh diagnostics, not paired optimization or new ordinary speedup.',
      'All40 target costs match unique presentation instance and Tick. Current cancellation cache fix remains: at most128model matrices prepared per target; 1152wholeworld rebuild has not recurred in measured targets.',
      'Existing historical matrix admission probe had zero repeated shapes in its cohort; current frame cache already reuses second private read. That evidence constrains redundant-cache hypotheses but is not current-source performance qualification. No new production optimization justified by current broad wall spans.'],
    priorHypothesisEvidence=str(historical),
    failuresPreserved=['Diagnostic builder nested-string escaping and prefer-const lint failed before capture; corrected, no failed timing window repeated.','Publication analysis initially ran before dependent input analysis finished; ENOENT preserved, then analyzed identical collected data after dependency completion.'],
    limitations=['No CPU sampler or browser/native trace activated. Prior76negative sampled deltas retained; GC/native execution remains unassigned inside these wall spans.','Visibility finalize has3.2ms tail in second window; not relabeled GC without trace proof.','No new human flicker acceptance. Production renderer/context/RAF/one-replacement and previous cancellation semantics unchanged.','N08-02A1/A2/A3 remainNOT_RUN; fullframe16.7ms/sustained60Hz, device/longrun, hearing and privilegedheap boundaries retained.'],
    next='Prioritize remaining selected_output_acquire with exact target-instance identity and current complete-frame/cadence evidence. Existing projection-product cache and inverse-scan trials lacked gain; do not repeat unchanged. If revisiting first model-matrix admission, measure within current target cohort before altering original structure proof, error order, or generic accessors.',hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='controller-demand-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8')as f:json.dump(record,f,ensure_ascii=False,indent=2);f.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('当前取消缓存修复生产基线上完成两轮控制器需求细分，各120输入、20目标实例精确关联、13进程正常退出；合计240输入/40目标/26退出/109负控执行。首轮需求归属0.005ms、请求校验0.090ms、palette0.735ms、bounds0.540ms、visibility1.035ms、finalize0.005ms、节奏/过滤/观察余量0.055ms；次轮visibility资源0.035ms、主视图0.795ms、阴影视图0.185ms、回调余量0.060ms，主视图含首次模型矩阵解析，不等同于视锥或原生自耗时。P95=84.6592/86.4776ms、max=113.2763/92.4545ms，均为诊断窗口，不宣称优化。40目标矩阵准备均不超过128，既有取消复用仍有效。旧矩阵准入探针零重复shape只约束假设，不作为当前验收；未增加无证据缓存。保留构建转义/lint失败和发布分析先于输入分析的依赖顺序失败；同数据顺序分析通过，无性能失败重采样。生产与防闪烁设置未变，资格仍NOT_RUN。')
task['implementation']['remaining'][0]='需求热点已收窄到主视图含首次矩阵解析约0.795ms、palette约0.735ms、bounds约0.540ms；消息归属/请求校验与资源查询占比小。优先定位当前目标帧selected_output_acquire的准入/提交/回读/数值验证及整帧等待，按精确实例与当前生产源测量；不要原样重复已拒绝的投影乘积缓存或求逆扫描。若优化矩阵首次解析，先证实当前目标中的结构证明/数值准备成本并保持失败顺序与通用访问器语义；历史零重复shape不证明当前性能。固定Tick、RAF-only、preserveDrawingBuffer=true、desynchronized=false、一次替换、正常取消版本退休/异常clear不变。N08-02 A1/A2/A3、完整长时/设备资格仍NOT_RUN；本轮诊断max113.2763ms、前轮普通max106.6456ms、76负采样时钟、131Rust忽略、听音与堆特权边界保留。'
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'])))
