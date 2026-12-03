"""Bind refreshed measurements, all control runs and the rejected optimization."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
snapshots=read(root/'docs/development/contracts/N08-INPUT-STAGE-REFRESH.json')['sources']
uniform=read(root/'docs/development/contracts/N08-CERTIFICATE-UNIFORM.json')
snapshots.extend([uniform['source'],read(base/'certificate-uniform-rejected-69d68la2/snapshot.json')])
old_cpu=base/'input-stage-cpu-before-acquisition.mjs'
snapshots.append(dict(path=str(root/'scripts/engine-product/input-stage-cpu.mjs'),snapshot=str(old_cpu),sha256=sha(old_cpu)))
hashes={};substitutions=[]


def bind(p,expected=None):
    p=pathlib.Path(p).resolve();actual=sha(p)
    if expected is not None and actual!=expected:
        row=next((r for r in snapshots if pathlib.Path(r['path']).resolve()==p and r['sha256']==expected and 'snapshot' in r),None)
        assert row,(p,actual,expected)
        substitutions.append(dict(source=str(p),snapshot=row['snapshot'],sha256=expected));p=pathlib.Path(row['snapshot']);actual=sha(p)
    assert expected is None or actual==expected,p
    hashes[str(p)]=actual;return p


def bound_json(p):
    r=read(bind(p))
    for field in ['hashes','artifactHashes','sourceHashes','projectHashes']:
        for source,h in r.get(field,{}).items():bind(source,h)
    return r


gates=[]
for task,run,count in [
 ('input-stage-refresh','0Kx2ly',1),('input-stage-refresh','cisce6',1),('input-stage-refresh','BqMHQ2',1),('input-stage-refresh','dy3AlX',1),
 ('certificate-uniform','HfTa6p',1),('render-worker-picture-window','dPiuXN',2),
 ('input-diagnostics-off','ohWGWM',1),('input-diagnostics-off','MMYQsy',1),('input-diagnostics-off','sr0Duv',1),
 ('certificate-copy-integration','c4d75b',1),('render-worker-picture-window','yCMV8K',2),
]:
    p=root/f'artifacts/engine-functional/N08/{task}/run-{run}/result.json';g=bound_json(p)
    assert g['status']=='PASS' and len(g['cases'])==count and all(c['status']=='PASS' for c in g['cases'])
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    gates.append(dict(path=str(p),cases=g['cases'],failures=g['failures'],skips=g['skips']))
    for artifact in g.get('artifactHashes',{}):
        if pathlib.Path(artifact).name=='prepared.json':bound_json(artifact)
for index,extra in [(4,4),(9,2)]:
    details=gates[index]['cases'][0]['details']
    assert len(details['cases'])==10 and len(details['faults'])==len(details['allocationPattern'])+extra
    assert details['allocated']==details['deleted'] and details['ownedAfterClose']==0
assert gates[4]['cases'][0]['details']['warmDuplicateQueries']==0

diagnostics=[]
for name,rel in [('stages','6xKEjn/capture-LbAACc'),('cpu','sLOqkr/capture-s6XKC4'),('acquisition','EZUbqP/capture-39kgqk'),('request','ZkkxTf/capture-0VSf6R')]:
    p=base/('input-capture-page-prepared-'+rel)/'result.json';raw=read(bind(p))
    assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
    analyses={}
    for file in ['input-latency-analysis','current-presentation-queue-analysis','input-host-stages-analysis','input-stage-refresh-analysis']:
        analyses[file]=bound_json(p.parent/(file+'.json'))
    assert len(analyses['input-stage-refresh-analysis']['negativeControls'])==29
    if name in ['acquisition','request']:
        file='input-stage-acquisition-analysis' if name=='acquisition' else 'input-request-stages-analysis'
        analyses[file]=bound_json(p.parent/(file+'.json'))
        assert len(analyses[file]['negativeControls'])==(5 if name=='acquisition' else 8)
    diagnostics.append(dict(name=name,raw=str(p),analyses=analyses,p95=raw['inputSummary']['p95UpperBoundMs'],budget=raw['inputSummary']['budget']))

trials=[]
for role,rel in [('candidate','Bsunf3/capture-7nXBUe'),('control','2ntZH4/capture-PrVYeA'),('repeat','Bsunf3/capture-TFH62M')]:
    p=base/('input-capture-page-prepared-'+rel)/'result.json';raw=read(bind(p));a=bound_json(p.parent/'input-latency-analysis.json')
    assert a['status']=='COLLECTION_VALIDATED' and len(a['negativeControls'])==5 and a['upperBoundMs']['samples']==120
    assert raw['optionalStageReports']=='NOT_ENABLED' and raw['retirement']==dict(checked=13,alive=[])
    trials.append(dict(role=role,raw=str(p),analysis=str(p.parent/'input-latency-analysis.json'),p95=a['upperBoundMs']['p95'],budget=a['budget']))
improvement=[trials[1]['p95']-trials[i]['p95'] for i in [0,2]];assert not all(n>=5 for n in improvement)
assert sha(uniform['source']['path'])==uniform['source']['sha256']

failure_path=root/'artifacts/engine-functional/N08/input-stage-refresh/run-je0dZK/result.json';failure=bound_json(failure_path);assert failure['status']=='FAIL'
failed_raw_path=base/'input-capture-page-prepared-sLOqkr/capture-6CEIow/result.json';failed_raw=read(bind(failed_raw_path));assert failed_raw['status']=='FAIL' and len(failed_raw['inputs'])==9
logs=[]
for prefix in ['input-stage-','input-request-stages-','certificate-uniform-']:
    for p in base.glob(prefix+'*.log'):
        bind(p);logs.append(str(p))
for name in ['N08-INPUT-STAGE-REFRESH','N08-INPUT-STAGE-CPU','N08-INPUT-STAGE-ACQUISITION','N08-INPUT-REQUEST-STAGES','N08-CERTIFICATE-UNIFORM']:
    c=read(bind(root/('docs/development/contracts/'+name+'.json')))
    for row in c.get('sources',[c['source']] if 'source' in c else []):bind(row['path'],row['sha256'])
for name in ['input-stage-refresh.mjs','input-stage-cpu.mjs','input-request-stages.mjs','analyze-input-stage-refresh.py','analyze-input-stage-acquisition.py','analyze-input-request-stages.py','prepare-certificate-uniform-control.mjs','check-certificate-uniform.mjs']:
    bind(root/'scripts/engine-product'/name)
bind(pathlib.Path(__file__))
record=dict(identity='n08-input-stage-progress/1',status='STAGES_VALIDATED_UNIFORM_EXPERIMENT_REJECTED',qualification='NOT_RUN',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),gates=gates,diagnostics=diagnostics,trials=trials,improvementMs=improvement,
    rejectedOptimization=dict(source=uniform['source']['path'],restoredSha256=uniform['source']['sha256'],candidateSnapshot=str(base/'certificate-uniform-rejected-69d68la2/skin-output-certificate.ts'),retained=False),
    failures=[dict(path=str(failure_path),raw=str(failed_raw_path),inputs=len(failed_raw['inputs']),failures=failure['failures'],scope='Overload at tick686,106.713205ms; incomplete diagnostic, not acceptance'),
        dict(scope='Setup/analyser/tool failures retained in logs',details='Two source-anchor build failures, CPU-adapter syntax build failure, original optional trace16384bound failure, unavailable studio/tsconfig.json invocation and failed shell quoting; corrected runs do not erase these.')],
    checks=dict(candidateTypesExit=0,candidateLintExit=0,restoredCertificateCases=10,restoredWindowCases=2),logs=logs,
    findings=[
        'Four complete diagnostic120input cohorts preserve original pixel/commit/retirement assertions. Host/renderer stage sources are current; CPU ring remains last128transactions, not a full-input profile.',
        'Latest request-cohort P95: input queue13.7036ms, request/reply16.0179ms, native wait8.4363ms, JSONparse0.3353ms, projection2.3192ms, pose admission1.4816ms. Renderer commit/publication41ms, callback work19.5ms, outside callbacks23.1ms;44/120inputs have old-picture publications after commit.',
        'Separate CPU diagnostic resources/camera9.6ms, main draw3ms, shadow preparation2.3ms. Acquisition observer156ordered batches: certificate enqueue1.9ms, instanced submission1.8ms, read0.4ms P95. These are nested diagnostic durations, not additive or causal speedup claims.',
        'Uniform cache removed repeated lookups and passed actual GL missing-uniform cleanup plus original lifecycle cases, but ordinary candidate130.1679/control100.8346/repeat117.2407ms failed predeclared retention. Source restored exactly; no production optimization retained this turn.',
        'Current non-flickering direct path, preserved drawing buffer, synchronized RAF publication, original authority and budgets remain. Restored actual Game/Scene pixels, pointer, idle, device recovery and resource retirement pass. User did not separately observe these new windows.',
    ],next=[
        'Reduce waiting between input commit and candidate preparation/publication using the full120cohort. Any changed scheduling must preserve authoritative picture identity and the synchronized non-flickering path; previously rejected replacement/extra-poll/Worker strategies require materially new evidence.',
        'Native wait still groups execution, transport and scheduling; split it further before calling it simulation-only. Do not target JSONparse or repeat fixed-uniform caching on current evidence.',
        'Input100ms is not yet stable across runs; full-frame16.7ms, sustained/DPI/profile qualification and existing listening/heap deferrals remain open.',
    ],sourceSubstitutions=substitutions,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='input-stage-progress-',dir=base))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
shutil.copyfile(plan_path,out.parent/'ENGINE-PLAN.before.json');task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('刷新四组各120输入分段诊断，原像素/账本/13进程回收通过；最新输入排队P95=13.7036ms、请求往返16.0179ms，其中原生等待8.4363ms、JSON解析0.3353ms、投影2.3192ms、姿态准入1.4816ms。渲染提交到发布41ms，回调内19.5ms、回调外23.1ms，44/120输入提交后仍先发布旧画面，各分位数不可相加。独立128事务CPU样本资源准备9.6ms；156批真实提交/证书调用有序且零溢出。固定证书参数缓存通过10生命周期与14故障，但普通候选130.1679/原版100.8346/复测117.2407ms无稳定收益，已精确撤回；恢复后原10生命周期及Game/Scene两项通过。保留9输入时过载失败、构建/分析失败；诊断99.2674ms单轮过线不算优化成功，资格仍NOT_RUN。')
task['implementation']['remaining'][0]='继续解决输入100ms与完整帧16.7ms预算，保持当前无闪烁直接路径。分段证据把重点收窄到提交后候选准备/发布等待，以及仍含执行、传输和调度的原生等待；JSON解析不是主要瓶颈。证书固定参数缓存无稳定收益已撤回，不重复此微优化。先用新因果证据检验调度改变，保留完整旧画面、权威Tick、原负载和完整校验；先前被否决的替换/额外轮询/Worker策略不得无依据重试。持续负载、DPI及其他剖面和Worker重启前的资源/项目切换/实际恢复仍待验收。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),gates=len(gates),bindings=len(hashes),status=record['status'])))
