"""Bind current native attribution and the rejected second-poll experiment."""
import datetime,hashlib,json,pathlib,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};seen=set();captured=[]
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with pathlib.Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
trial=root/'docs/development/contracts/N08-SECOND-POLL-DELAY.json';spec=read(trial);original=spec['source'];candidate=pathlib.Path(original['snapshot']).with_name('candidate-viewport-presentation-scheduler.ts')
aliases={(original['path'],sha(candidate)):str(candidate)}
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();key=str(p);actual=hashes.get(key) or sha(p)
    if expected is not None and actual!=expected:
        frozen=aliases.get((key,expected));assert frozen,(key,expected,actual)
        assert sha(frozen)==expected;hashes[frozen]=expected
        row=dict(original=key,sha256=expected,capturedAs=frozen)
        if row not in captured:captured.append(row)
        return pathlib.Path(frozen)
    hashes[key]=actual;return p
def bound(p):
    p=bind(p);r=read(p)
    if p in seen:return r
    seen.add(p)
    for kind in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,h in r.get(kind,{}).items():
            q=bind(name,h)
            if q.name=='prepared.json':bound(q)
    return r
def gate(p,count):
    r=bound(p);assert r['status']=='PASS' and not r['failures'] and not r['skips'] and not r['changedInputs']
    assert len(r['cases'])==count and all(c['status']=='PASS' for c in r['cases']);return r
contract=root/'docs/development/contracts/N08-EFFECTS-CURRENT-QUEUE.json';current=read(bind(contract));bind(current['baseline'],current['baselineSha256'])
for group in ('hashes','unchangedPresentation'):
    for p,h in current['production'][group].items():bind(p,h)
assert sha(original['path'])==original['sha256'];bind(original['snapshot'],original['sha256']);bind(candidate);bind(trial)
folder=base/'input-capture-page-prepared-D6ITEQ/capture-iMx2k1';raw=read(bind(folder/'result.json'))
assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
gate(root/'artifacts/engine-functional/N08/deferred-native-marks/run-6YzHdk/result.json',1)
bound(folder.parent/'prepared.json')
analyses={}
for name,count in [('fence-callback-analysis',9),('input-publication-waits-analysis',8),('native-message-tasks-analysis',5),('native-wait-partition-analysis',4),('browser-frame-feedback-analysis',5),('fence-poll-callbacks',4),('permission-poll-timers',4)]:
    a=bound(folder/(name+'.json'));assert len(a['negativeControls'])==count;analyses[name]=a
partition=analyses['native-wait-partition-analysis'];timers=analyses['permission-poll-timers'];publication=analyses['input-publication-waits-analysis']
assert len(partition['originalNegativeControls'])==14 and len(publication['originalNegativeControls'])==29 and timers['originalNegativeControls']==13
assert publication['summary']['samples']==120
checks=[]
for line in (base/'second-poll-delay-check.log').read_text(encoding='utf8').splitlines():
    if not line.startswith('PASS '):continue
    p=pathlib.Path(line.split('; ')[1])/'result.json';g=gate(p,3 if 'presentation-scheduler-' in str(p) else 2);checks.append(str(p))
assert len(checks)==6
picture=root/'artifacts/engine-functional/N08/render-worker-picture-window/run-OQVijK/result.json';gate(picture,2);checks.append(str(picture))
inputs=[]
for label,build,capture,run in [('candidate','input-capture-page-prepared-nsW7MI','capture-hZ3BAJ','run-9twtIw'),('control','input-capture-page-prepared-UpWVlB','capture-URaefb','run-FmZHsX')]:
    p=root/'artifacts/engine-functional/N08/input-diagnostics-off'/run/'result.json';gate(p,1)
    f=base/build/capture;r=read(bind(f/'result.json'));a=bound(f/'input-latency-analysis.json');bound(f.parent/'prepared.json')
    assert r['status']=='PASS' and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[])
    assert len(a['negativeControls'])==5 and r['optionalDiagnostics']==dict(fence='undefined',gpu='undefined',schedule='undefined',drawControl='undefined')
    inputs.append(dict(label=label,gate=str(p),raw=str(f/'result.json'),analysis=str(f/'input-latency-analysis.json'),measurement=r['measurement']['input'],negativeControls=a['negativeControls'],retirement=r['retirement']))
assert inputs[0]['measurement']['budget']=='FAIL' and inputs[0]['measurement']['p95UpperBoundMs']>inputs[1]['measurement']['p95UpperBoundMs']
for line in (base/'second-poll-delay-restored-check.log').read_text(encoding='utf8').splitlines():
    if line.startswith('PASS '):p=pathlib.Path(line.split('; ')[1])/'result.json';gate(p,3);checks.append(str(p))
for pattern in ('effects-current-queue-*.log','second-poll-delay-*.log'):
    for p in base.glob(pattern):
        if p.name!='effects-current-queue-record.log':bind(p)
for name in ('analyze-permission-poll-timers.py','check-second-poll-delay.mjs','prepare-second-poll-delay-control.mjs'):bind(root/'scripts/engine-product'/name)
bind(pathlib.Path(__file__))
record=dict(identity='n08-effects-current-queue-progress/1',status='CURRENT_NATIVE_ATTRIBUTION_VALIDATED_SECOND_POLL_DELAY_REJECTED_AND_RESTORED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=current['baseline'],diagnosticRaw=str(folder/'result.json'),analysisPaths={name:str(folder/(name+'.json')) for name in analyses},cacheWaitUnion=partition['cacheWaitUnion'],mainFence=analyses['fence-callback-analysis']['main'],timerWait=timers['totals'],inputPublication=publication['summary'],browserFeedback=analyses['browser-frame-feedback-analysis']['summary'],trial=dict(contract=str(trial),checks=checks,inputs=inputs,candidateRepeat='NOT_RUN: first candidate failed the mandatory budget and improvement criteria; no retry for a favorable result.',decision='REJECTED',restoredSha256=sha(original['path']),candidateSnapshot=str(candidate)),capturedSourceBindings=captured,limitations=['Detailed native trace covers first8inputs,875.7ms; scalar publication stages cover120inputs. Diagnostic98.783ms is not an ordinary qualification.','Cache-permission timing is not GPU execution/readiness. Requested timer delays are application-side interval intersections, not OS timer eligibility.','Explicit GC/deserialization/browser scopes are exclusive union allocations. JS callback scope is not native self-time; untraced time is not assumed idle.','Fixed visible UI presenter,preserveDrawingBuffer true,desynchronized false,RAF-only publication unchanged. Temporal whole-window flicker not independently measured in this run.','Current ordinary control101.5013ms FAIL remains in evidence despite previous retained-effects93.44/96.77ms passes. Full N08-02 qualification remains NOT_RUN.','Initial timer negative-control mutation hit an out-of-cohort request and failed; preserved original log. Corrected control targets an actually analyzed task4 request; all17 checks pass.'],next=['Keep adopted effects selector and restored0/4ms scheduler. Do not infer speedup by subtracting timer delay.','Investigate remaining JS work and candidate/RAF deadline alignment using current source; preserve GPU validation and do not reintroduce rejected direct presentation.','Continue full N08-02 matrix qualification separately; owner listening/admin heap deferrals unchanged.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='effects-current-queue-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('保留副作用定向订阅后重新采集无CPU profiler原生细分：875.7ms详细窗中缓存等待并集109.643ms，明确反序列化13.395ms、GC3.365ms、布局绘制19.638ms、JS回调47.773ms；120同输入提交到发布均值22.247ms/P9540.6ms。33主栅栏许可等待均值2.784ms、许可到轮询4.795ms；第二任务104.358ms许可后等待中86.158ms与请求4ms延时相交，17定时器负控通过。冻结并试验第二延时4→1ms，原/候选各7调度生命周期及真实Game/Scene2用例通过，但普通120输入候选P95109.6169msFAIL、相邻原实现101.5013msFAIL，各5负控/13回收；首轮失败后不再重采求通过，已逐字恢复0/4ms源码并通过原调度检查。许可不代表GPU完成，不能将延时直接视为可节省量。')
task['implementation']['remaining'][0]='保持副作用定向订阅与固定UI画布/同步保留WebGL/RAF-only；第二准备延时1ms试验失败已恢复0/4ms。当前原实现相邻普通输入P95101.50ms仍略超100ms，不覆盖此前93.44/96.77ms结果；继续定位JS工作、候选与RAF截止对齐，完整帧/GPU/剖面重复/DPI/内存资格仍待验，不把缓存许可等同GPU完成，不降低负载或预算。听音及管理员堆采样按用户要求暂缓。'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(out),bindings=len(hashes),trial='REJECTED_AND_RESTORED')))
