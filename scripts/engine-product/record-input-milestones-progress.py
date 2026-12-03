"""Record bounded renderer/host diagnostics without promoting performance qualification."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};cache={}
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();s=p.stat();key=(s.st_size,s.st_mtime_ns)
    if p not in cache or cache[p][0]!=key:
        with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
        a=p.stat();assert key==(a.st_size,a.st_mtime_ns);cache[p]=(key,h)
    h=cache[p][1];assert expected is None or expected==h,(str(p),expected,h)
    hashes[str(p)]=h;return p

def bound(p):
    d=read(bind(p))
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for file,h in d.get(key,{}).items():bind(file,h)
    return d

def gate(name,run,count):
    p=root/'artifacts/engine-functional/N08'/name/run/'result.json';d=bound(p)
    assert d['status']=='PASS' and len(d['cases'])==count and not d['failures'] and not d['skips'] and not d['changedInputs']
    assert all(c['status']=='PASS' for c in d['cases']);return str(p)
receipt_path=base/'certificate-block64-final-verification.json';receipt=read(bind(receipt_path))
prior_path=base/'certificate-block64-progress-02rzbah0/result.json';prior=read(bind(prior_path,receipt['hashes'][str(prior_path)]))
production=prior['productionSources']
for p,h in production.items():bind(p,h)
for name in ('N08-INPUT-PUBLICATION-MILESTONES.json','N08-INPUT-HOST-MILESTONES.json'):
    c=bound(root/'docs/development/contracts'/name)
    for p,h in c['sourceHashes'].items():bind(p,h)
observer=gate('input-publication-milestones-observer','run-ZRz9ib',2)
runs=[]
for label,folder,gate_name,run in [('renderer','input-capture-page-prepared-xDvPwv/capture-zG6lm0','input-publication-milestones','run-FII8w4'),('host','input-capture-page-prepared-xDwZAN/capture-XlD4hW','input-host-milestones','run-R6C0iN')]:
    f=base/folder;g=gate(gate_name,run,1);raw=bound(f/'result.json');original=bound(f/'input-latency-analysis.json');a=bound(f/'input-publication-milestones-analysis.json');bound(f.parent/'prepared.json')
    assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['exit']==dict(code=0,signal=None)
    assert raw['retirement']==dict(checked=13,alive=[]) and not raw.get('forcedCleanup')
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    assert a['orderedSerialInputs']==120 and not a['unorderedInputs'] and not a['open'] and len(a['controls'])==6
    assert len(original['negativeControls'])==5 and original['budget']=='PASS'
    runs.append(dict(label=label,gate=g,raw=str(f/'result.json'),analysis=str(f/'input-publication-milestones-analysis.json'),input=original['upperBoundMs'],stages=a['stages'],inputToJsPublication=a['inputToPublicationMs'],traceRows=a['traceRows'],completeCandidates=a['completeCandidateCount'],retirement=raw['retirement']))
    if label=='host':
        host=bound(f/'input-host-stages-analysis.json');cohort=bound(f/'input-milestone-cohorts-analysis.json')
        assert len(host['negativeControls'])==10 and len(cohort['negativeControls'])==4
        assert len(raw['hostInputStages']['rows'])==720 and raw['hostInputStages']['overflow']==0
        runs[-1].update(hostStages=host['summary'],firstFrame=cohort['summary'],coalescedInputCount=cohort['coalescedInputCount'],slowestSixMeans=cohort['slowestSixMeans'],cohortAnalysis=str(f/'input-milestone-cohorts-analysis.json'))
# Original browser-task attribution is historical diagnostic evidence, not a new capture.
historical=base/'input-capture-page-prepared-xrO4PA/capture-WkQqXX/retained-native-tasks-analysis.json';hist=read(bind(historical))
for pattern in ('*input*milestones*.mjs','*input*milestones*.py','input-publication-milestones.mjs','analyze-input-milestone-cohorts.py'):
    for p in (root/'scripts/engine-product').glob(pattern):bind(p)
for pattern in ('input-milestones-*.log','input-host-milestones-*.log','input-host-milestones-capture-before-*.mjs'):
    for p in base.glob(pattern):
        if p.name!='input-host-milestones-progress-record.log':bind(p)
bind(base/'input-milestones-builder-before-crlf-fix.mjs');bound(base/'input-host-milestones-registration.json')
assert not (base/'input-host-milestones-oxlint.log').read_text(encoding='utf-8-sig').strip()
bind(__file__)
record=dict(identity='n08-input-milestones-progress/1',status='ALL120_HOST_AND_PUBLICATION_STAGES_CORRELATED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(prior_path),reusedHistoricalVerification=str(receipt_path),productionChanged=False,productionSources=production,observerGate=observer,runs=runs,
    historicalNativeAttribution=dict(path=str(historical),cacheWait=hist['cacheWait'],scope='Earlier bounded8input973.9ms trace, not current120input percentages or evidence of new improvement.'),
    findings=[
        'Minimal six renderer events,8192row bound,one selected canvas. First capture2854rows/503complete candidates; second3200/575. Zerooverflow/invalid, all120 identities ordered, originalpixels/ledger/audio/13process retirement unchanged. Added720original host marks only; noGPU/nativeprofiler orperTick hostlogging.',
        'Host capture input-to-store P9534.3ms; queue-to-request13.5032ms,request-to-reply15.6809ms,reply-to-commit.0084ms,commit-to-publish.0596ms,publishcall1.8156ms. These are independent stage percentiles; never addP95s or subtractabsoluteclocks. Queue span includes scheduling delays, notproof all13.5ms isrequired60Hzphase.',
        'First eligible frame P95.5ms max.9ms. Sixinputs publish a laterTick; priorstoreToCommittedFrame metric refers to the selected published frame, not necessarily firstReactcommit. Its26.2msmax isnotReactexecution. Slowest6samecohort:firstcommitmean.4333ms,first-to-selectedmean8.65ms,hostqueuemean12.1151ms,requestmean13.8112ms,publishmean1.6743ms.',
        'Diagnostic fullinputP9591.2093/94.2157ms; JSpublicationP9562.9/62.4ms. Zero stale capture requests definitely afterJSpublication underroundtripclockbounds, but ambiguousrequestsremain andGPU/compositorlatency isnotzero bythisevidence. Screenshotreceipt remainsanobservedupperbound, notphysicalinput.',
        'Existing native wallpartition found deserialize7.003ms/GC5.029ms within122.465mscachewaitunion; callbacks51.684/layout-paint29.650/browserother15.299ms were larger. HistoricalcallbackenclosuresarenotCPUselftime and cannotbe appliedascurrentend-to-endpercentages. Newhost spans donotprove a singledecoder/GCorbrowserfunction bottleneck.',
        'No new productionoptimization accepted. Existing validatedadjacent-static reuse remains; rejectedcertificate64 stillrestored. PreserveRAF-only/max2prep0and4ms,preservedbuffer,synchronizedcontext,nativeUI2. No newvisualflickeracceptance claimed.'
    ],failuresPreserved=['Initial renderer builder CRLF-sensitive anchor failed beforebuild; correctedsingleanchor, originalsnapshot/log retained.','Five host collector adapter/registration preflights failed beforecapture. Fullbuild records sixidentical hosttransform invocations,11rawentries/6unique; exactcounts andidentity validationsretained. Frozenoriginalcontract restoredbyte-exact; preflightclarification recordedseparately.','Attempted eslint path unavailable; actualprojectoxlint targetedcheck passed. No installation.'],
    next='Preserve current no-flicker path. Instrument the current request-to-reply15.68ms span with input-specific worker/decoder boundary marks and examine the six later-Tick publication cases; do not blame React/GC or repeat rejected scheduler/certificate trials without matched evidence. N08qualification remainsNOT_RUN.',hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='input-milestones-progress-',dir=base));p=out/'result.json';p.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');assert not any('input-milestones-progress-' in e for e in task['evidence']);task['evidence'].append(p.relative_to(root).as_posix())
task['implementation']['completed'].append('低开销输入/发布里程碑两轮各120输入完成：2854/3200标记、503/575候选完整、原像素/账本/音频/13进程回收通过，诊断输入P9591.2093/94.2157ms；2观察器用例、每轮6里程碑与5原输入负控通过。第二轮增加720条原6宿主标记和10负控，入队到请求P9513.5032ms、请求到回复15.6809ms、回复提交0.0084ms、提交发布0.0596ms、发布调用1.8156ms。输入到store P9534.3ms，首次可用React帧P950.5ms/max0.9ms；6输入选择较新Tick，原store到选中帧26.2ms尾部不能标成React阻塞，4关联负控通过。最慢6样本首次帧均值0.4333ms、首次到选中8.65ms、宿主排队12.1151ms/请求13.8112ms。保留初始CRLF和5适配器预检失败及工具路径失败，项目oxlint通过。历史原生反序列化/GC占比较小的结论仍限定原8输入缓存等待窗口，不外推当前全链路。本轮无生产变更，防闪烁策略及N08三项NOT_RUN保持。')
task['implementation']['remaining'][0]=record['next']+' N06听音/N08-01管理员堆采样暂缓保持。';plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(p),bindings=len(hashes),productionChanged=False,status=record['status'])))
