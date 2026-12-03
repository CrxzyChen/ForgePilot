"""Record complete receiver operation timings without calling them native selfCPU."""
import datetime,hashlib,json,pathlib,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};seen=set()
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with pathlib.Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p,h=None):
    p=pathlib.Path(p).resolve();actual=hashes.get(str(p)) or sha(p);assert h is None or actual==h,(str(p),h,actual);hashes[str(p)]=actual;return p
def bound(p):
    p=bind(p);r=read(p)
    if p in seen:return r
    seen.add(p)
    for kind in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,h in r.get(kind,{}).items():
            q=bind(name,h)
            if q.name=='prepared.json':bound(q)
    return r
contract=root/'docs/development/contracts/N08-RECEIVER-OPERATION-PHASES.json';bound(contract)
folder=base/'input-capture-page-prepared-yr740c/capture-RNY307';a=bound(folder/'receiver-operation-analysis.json');latency=bound(folder/'input-latency-analysis.json');raw=bound(folder/'result.json')
gp=root/'artifacts/engine-functional/N08/receiver-operation-phases/run-hYsH9Z/result.json';gate=bound(gp)
assert gate['status']=='PASS' and len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
bound(folder.parent/'prepared.json')
assert a['rows']==1036 and a['groups']['delta']['elapsed']['samples']==796 and a['groups']['other']['elapsed']['samples']==240
assert len(a['negativeControls'])==8 and len(latency['negativeControls'])==5 and a['retirement']==dict(checked=13,alive=[])
observer_path=base/'receiver-phase-observer-final-check.log';observer=json.loads(observer_path.read_text(encoding='utf8').lstrip('\ufeff'));assert observer['status']=='PASS' and len(observer['checks'])==8
previous=base/'diagnostic-callback-progress-_9fvron7/result.json';bind(previous)
for name in ('receiver-phase-observer.ts','check-receiver-phase-observer.mjs','prepare-receiver-operation-phases.mjs','capture-receiver-operation-phases.mjs','analyze-receiver-operation-phases.py'):bind(root/'scripts/engine-product'/name)
bind(pathlib.Path(__file__))
for pattern in ('receiver-operation-*.log','receiver-phase-observer-*.log'):
    for p in base.glob(pattern):
        if p.name!='receiver-operation-record.log':bind(p)
method=bound(base/'studio-engine-profile-prepared-CrRAtG/method.json');assert len(method['edits'])==64 and len({json.dumps([e['path'],e.get('before'),e.get('after')]) for e in method['edits']})==17
bind(base/'receiver-operation-record.log');bind(base/'receiver-operation-record-before-metadata-fix.py')
record=dict(identity='n08-receiver-operation-progress/1',status='RECEIVER_OPERATION_COST_BOUNDED_AND_FULL120_INPUT_COLLECTED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),gate=str(gp),raw=str(folder/'result.json'),analysis=str(folder/'receiver-operation-analysis.json'),rows=a['rows'],serials=a['serials'],ticks=a['ticks'],groups=a['groups'],observerChecks=observer['checks'],negativeControls=a['negativeControls'],originalInputNegativeControls=latency['negativeControls'],input=a['input'],retirement=a['retirement'],productionChanged=False,
    findings=['Recorded every1036private-portpublication operation afterwarmup:796delta and240other updates; no overflow,eviction,failedrowsoractive scopes atstop. Allmessage mean0.800965ms/P951.4ms,max10.5ms; deltaonlymean1.025377ms/P951.4ms,max10.5ms. Do not dilute delta cost using scalar updates.',
    'Delta exclusive means: patch_apply0.570477ms, number_admission0.172990ms,delta_validate0.100126ms,finalpayloadownership0.066834ms,storepublish0.021859ms. Orderchecksare0.002889ms; otherphases small. Private graph traversal inside patchapply remains bundled,not builtin-specific.',
    'The roughly1msdelta receiver scope cannot by itself account for the previous tens-of-mscommit-to-publish interval. Scope excludes priorMessageEventdata decoding, laterReactmicrotasksandRAF/GPUwaits; this is a scope comparison,not same-run causal subtraction.',
    'Capture full120inputs/600warmup/1198objects/32actors/DPI1 retains diagnosticP9596.7281msPASS,13processretirement and5originalnegativecontrols. Eightnewconservation/cohortcontrols and8fakeclockobserverchecks pass. This is not ordinary performance improvement orcompleteN08qualification.',
    'Only diagnostic build hooks changed:17unique source edits applied64times across shared build bundles. Renderer observer enabled only duringinputcohort; disabled helpers still addcalls inotherrealms. No CPUprofiler startup or per-node clocks. Production source hashes andnonflickeringpresenterpath unchanged.'],
    limitations=a['limitations'],next=['Prioritize larger measuredframe-preparation/queueing cost over smallreceiver orderchecks. Inspect visibility,shadowcaster preparation andresource/camera work while respecting existing private matrix borrow andprevious rejected cache experiments.','Keep actual receiverdelta1.025ms baseline as guard for anyfuture transport work. Do not claim deepnative freeze/enumeration shares until directly measured.','FullN08-02profile/DPI/repetition/input/memory qualification remains pending; listening/adminheap deferrals unchanged.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='receiver-operation-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(x['status']=='NOT_RUN' for x in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('补完整消息接收操作分段，未使用CPU采样或逐节点计时：600热身后120输入窗口记录全部1036次接收，其中796增量/240其他更新，无溢出、淘汰、失败或未闭合范围。全部接收均值0.801ms/P951.4ms；增量单列均值1.025ms/P951.4ms、最大10.5ms。增量互斥均值：补丁处理0.570ms、数值准入0.173ms、增量校验0.100ms、最终所有权0.067ms、通知0.022ms；递归内置成本未被冒认。原5输入负控、8分段负控和8观察器时钟/异常/容量检查通过，13进程回收。诊断输入P9596.728ms单列，不作普通优化或完整资格；接收边界排除消息解码及后续React/RAF/GPU等待，不能把约1ms与历史发布等待直接相减。生产源码与不闪烁呈现路径未变。')
task['implementation']['remaining'][0]='保持固定UI画布、同步保留WebGL与0/4ms RAF-only调度。消息接收增量分段均值1.025ms/P951.4ms，补丁处理0.570ms是接收内最大项，但不足以独自解释历史几十毫秒发布等待；下一步优先较大的帧准备/可见性/阴影投射者/资源相机与排队，复用现有私有矩阵借用，避免重复已拒绝缓存试验。深层原生内置占比仍未测明，不按(program)或范围时间冒认。普通输入稳定性、完整N08矩阵/内存资格及听音/管理员堆采样暂缓仍待完成。'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(out),bindings=len(hashes),deltaMeanMs=a['groups']['delta']['elapsed']['mean'],productionChanged=False)))
