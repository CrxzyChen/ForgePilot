"""Bind current input-only RPC attribution and the rejected private index trial."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};cache={}
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    p=pathlib.Path(p).resolve();st=p.stat();signature=(st.st_size,st.st_mtime_ns)
    if p not in cache or cache[p][0]!=signature:
        with p.open('rb') as f:value=hashlib.file_digest(f,'sha256').hexdigest()
        after=p.stat();assert signature==(after.st_size,after.st_mtime_ns);cache[p]=(signature,value)
    return cache[p][1]
alias_path=base/'input-worker-tools-lint-snapshots-p62esx3z/aliases.json';aliases=read(alias_path);by_path={pathlib.Path(r['path']).resolve():r for r in aliases}
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();actual=sha(p)
    if expected is not None and actual!=expected:
        alias=by_path.get(p);assert alias and alias['expectedSha256']==expected and alias['currentSha256']==actual,(str(p),expected,actual)
        snapshot=pathlib.Path(alias['snapshot']);assert sha(snapshot)==expected;hashes[str(snapshot)]=expected
    hashes[str(p)]=actual;return p

def bound(p):
    d=read(bind(p))
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for file,h in d.get(key,{}).items():bind(file,h)
    return d

def gate(name,run,count):
    p=root/'artifacts/engine-functional/N08'/name/run/'result.json';d=bound(p)
    assert d['status']=='PASS' and len(d['cases'])==count and not d['failures'] and not d['skips'] and not d['changedInputs'] and all(c['status']=='PASS' for c in d['cases'])
    return dict(path=str(p),cases=d['cases'])
receipt_path=base/'input-milestones-final-verification.json';receipt=read(bind(receipt_path));prior_path=base/'input-milestones-progress-qlmrvxso/result.json';prior=read(bind(prior_path,receipt['hashes'][str(prior_path)]))
production=prior['productionSources']
for p,h in production.items():bind(p,h)
bind(alias_path)
for row in aliases:
    bind(row['path'],row['currentSha256']);bind(row['snapshot'],row['expectedSha256'])
    current=pathlib.Path(row['path']).read_text(encoding='utf8');before=pathlib.Path(row['snapshot']).read_text(encoding='utf8')
    assert ''.join(line for line in current.splitlines(keepends=True) if not line.startswith('// oxlint-disable-next-line'))==before
contracts=[]
for name in ('N08-INPUT-WORKER-MILESTONES.json','N08-INPUT-RENDER-APPLY-STAGES.json','N08-RENDER-PATCH-INDEX.json'):
    p=root/'docs/development/contracts'/name;c=bound(p);contracts.append(str(p))
    if 'source' in c:bind(c['source'],c['sourceSha256']);bind(c['snapshot'],c['sourceSha256'])
    for f,h in c.get('sourceHashes',{}).items():bind(f,h)
runs=[]
for label,folder,gate_name,run in [('rpc','input-capture-page-prepared-KKkKLL/capture-LL8EOW','input-worker-milestones','run-euScX8'),('apply','input-capture-page-prepared-yAPy2t/capture-YEvIpH','input-render-apply-stages','run-is5OWA')]:
    f=base/folder;g=gate(gate_name,run,1);raw=bound(f/'result.json');bound(f.parent/'prepared.json')
    a=bound(f/'input-latency-analysis.json');pub=bound(f/'input-publication-milestones-analysis.json');host=bound(f/'input-host-stages-analysis.json');worker=bound(f/'input-worker-stages-analysis.json');cohort=bound(f/'input-milestone-cohorts-analysis.json');wait=bound(f/'input-candidate-wait-analysis.json')
    assert len(raw['inputs'])==120 and raw['status']=='PASS' and raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    assert raw['retirement']==dict(checked=13,alive=[]) and raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    assert len(raw['hostInputStages']['rows'])==720 and len(raw['workerInputStages']['rows'])==120
    assert raw['workerInputStages']['overflow']==raw['hostInputStages']['overflow']==0
    assert [len(v) for v in [a['negativeControls'],pub['controls'],host['negativeControls'],worker['negativeControls'],cohort['negativeControls'],wait['negativeControls']]]==[5,6,10,12,4,3]
    assert a['budget']=='FAIL' and a['upperBoundMs']['p95']>100 and pub['orderedSerialInputs']==120 and not pub['open']
    r=dict(label=label,gate=g['path'],raw=str(f/'result.json'),input=a['upperBoundMs'],budget=a['budget'],host=host['summary'],worker=worker['summary'],publication=pub['stages'],candidateWait=wait['summary'],slowestSixCandidateWait=wait['slowestSixMeans'],retirement=raw['retirement'])
    if label=='apply':
        phases=bound(f/'input-render-apply-stages-analysis.json');assert len(phases['negativeControls'])==5
        r.update(applyPhases=phases['summary'],slowestSixApplyPhases=phases['slowestSixMeans'])
    runs.append(r)
trial=gate('render-patch-index','run-dYxfWV',2);cases=trial['cases'];assert cases[0]['details']['cases']==12
local=cases[1]['details'];assert local['fullFrameEquality']==121 and local['rounds']==21 and local['measured']==24 and local['warmup']==96
assert local['decision']=='REJECT_LOCAL_GAIN_OR_TAIL_NOT_ESTABLISHED' and local['reduction']<.10
candidate=bound(base/'render-patch-index-candidate-lztfh8cu/candidate.json')
bind(candidate['candidate'],candidate['candidateSha256']);bind(candidate['source'],candidate['sourceSha256']);bind(candidate['snapshot'],candidate['sourceSha256'])
for pattern in ('*input*worker*milestones*.mjs','*input*render*apply*stages*.mjs','analyze-input-render-apply-stages.py','analyze-input-candidate-wait.py','check-render-patch-index.mjs'):
    for p in (root/'scripts/engine-product').glob(pattern):bind(p)
for pattern in ('input-worker-milestones-*.log','input-render-apply-stages-*.log','render-patch-index-*.log'):
    for p in base.glob(pattern):
        if p.name!='input-worker-milestones-progress-record.log':bind(p)
assert not (base/'input-worker-milestones-tools-lint-final.log').read_text(encoding='utf-8-sig').strip()
bind(__file__)
record=dict(identity='n08-input-worker-milestones-progress/1',status='RPC_AND_APPLY_PHASES_ATTRIBUTED_INDEX_TRIAL_REJECTED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(prior_path),reusedHistoricalVerification=str(receipt_path),productionChanged=False,productionSources=production,contracts=contracts,runs=runs,indexTrial=dict(gate=trial['path'],candidate=candidate,semantic=cases[0]['details'],local=local),sourceAliases=aliases,
    findings=[
        'Two current isolated diagnostic captures retain all120inputpixels/commitledger/audio/13ownerretirements,720hostmarks and120input-only RPCrecords. Original5input/6milestone/10host/12RPC/4cohortcontrols plus3candidatewaitcontrols pass each. Secondrun adds5nestedapplyphasecontrols. CollectionPASS but inputP95109.8252/117.8477msFAIL100, not acceptedordinaryresults and not a causal overhead comparison.',
        'FirstRPC:mainreceiptdecoderP95.0228ms,renderapply4.2034ms,nativeRPC9.4617ms,workerprojection.5737ms/render1.6977ms/poseaccept1.6026ms,transport-and-queue remainder1.2394ms. NativeRPC isnotpureCPU and remainder includes serialization/queueing. Noabsoluteclocksubtraction.',
        'Secondrun exactrenderapply nestedP95:fields.5363ms/layout.0127ms/numericadmission.3348ms/patchapplication3.6605ms/commit.0151ms,whole4.2577ms. Slowest6rendercalls patchapplicationmean4.4560of5.13345ms; wallspansstillincludeGC/preemption. Whole-inputtail andrender-calltail aredifferentcohorts.',
        'Actualcandidateintervalpartitionall120:slowest6input firsteligibleframe-to-selectedcandidate mean33.9333/37.4333ms. Olderadmission12.35/11.2667ms,olderready-to-complete2.5667/2.5833ms,no-activecandidate19.0167/23.5833ms. Emptygap containsprior drawfence/scheduler/content readiness; notwhollyGPUdriver orbrowser work. This remainslargerordinary-tail targetthanreceipt decoding.',
        'Measuredapply hotspot motivatedisolatedprivateentryindex trial. Reuse semanticID-to-allpositions forprivatelyownedimmutable arrays; unknownchangedentriesstilladmitted,duplicateupdateslastwins,sparsearrays/order/removal/latefailure/nullclear/defaultgenericpreserved.12semanticchecks and121fullframecomparisons pass.',
        'Complete syntheticdecoder workload1024static128changing,96warm24measured21alternatingrounds:median.8769375to.8628792ms only1.6031percent; P951.58425to1.59187msworse. Frozen>=10percent/noP95regressionnotmet; candidateremainsartifactonly, noordinarycandidateorsustainedtrialrun. Doesnotjustifyretainingindex orrelabelingsyntheticworkasreal32actorcontrolleracceptance.',
        'Targetedtoolslint initiallyflaggedintentional repositorygeneratedFunction/ASCII-sort/sparse-regression constructs. Addedonly explanatoryper-line directives;5originalsource snapshots andbyteidenticalexecutable-textcheckbindexistingcaptures. Finaltargetedlintpasses; originalfailure retained. No productlinterrules changed.',
        'No productionchanges; currentRAF-only/max2prep0and4ms/preservedbuffer/synchronizedcontext/nativeUI2 remain. No newphysicalnoflickeracceptanceclaim. N08A1/A2/A3remainNOT_RUN.'
    ],next='Preserve current production/no-flicker path. In the selected-candidate empty interval, mark existing prior-draw-fence polls and scheduler/content rejection reasons without extraGLqueries, separating confirmedpending time from unobserved eligibility. For mainapply, measure ownership/freezing versus listapplication and allocations before another optimization; the full-list index hypothesis is rejected by the complete decoder trial. Do not repeat rejected index/certificate/timer variants unchanged.',hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='input-worker-milestones-progress-',dir=base));p=out/'result.json';p.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');assert not any('input-worker-milestones-progress-' in e for e in task['evidence']);task['evidence'].append(p.relative_to(root).as_posix())
task['implementation']['completed'].append('当前低开销RPC/主线程apply分段完成两轮各120输入、720宿主标记及13进程回收；原5输入/6里程碑/10宿主/12RPC/4关联负控和新增3候选区间负控均通过，第二轮5嵌套阶段负控通过。诊断P95109.8252/117.8477ms均FAIL100预算，未当普通资格或因果开销对照。首轮回执解码P950.0228ms、主线程render.apply4.2034ms、原生往返9.4617ms、传输排队余量1.2394ms；第二轮apply内部字段0.5363/布局0.0127/数值准入0.3348/patch应用3.6605/提交0.0151ms。最慢6个render调用patch均值4.4560/总5.13345ms，不能排除GC抢占；最慢输入是另一组，首次帧到选中候选均值33.9333/37.4333ms，其中无活动候选19.0167/23.5833ms，尚不能全归GPU。私有稳定列表索引试验12语义用例/121帧对照通过，但1024静态128变化、96热身24测量21交替完整解码中位0.87694→0.86288ms仅1.60%，P951.58425→1.59187ms，不满足冻结10%/尾部不退化条件，候选仅留artifact未进入生产。工具lint意图性规则说明仅加注释、5旧源码快照绑定；最终lint通过。防闪烁、生产源码和N08验收状态保持。')
task['implementation']['remaining'][0]=record['next']+' N06听音/N08-01管理员堆采样暂缓不变。';plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(p),bindings=len(hashes),aliases=len(aliases),productionChanged=False,status=record['status'])))
