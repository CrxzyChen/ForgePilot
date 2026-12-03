"""Preserve a rejected direct-PBO experiment and the restored ordinary baseline."""
import copy,datetime,hashlib,json,math,pathlib,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};archives={};substitutions=[]
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with pathlib.Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
for p in(base/'certificate-direct-unpack-before-a4d3msx8').iterdir():
    if p.is_file():archives[sha(p)]=bind(p)
def verify(rows):
    for name,h in rows.items():
        if pathlib.Path(name).is_file()and sha(name)==h:bind(name)
        else:
            assert h in archives,(name,h)
            row=dict(source=name,sha256=h,snapshot=str(bind(archives[h])))
            if row not in substitutions:substitutions.append(row)
def stats(v):
    v=sorted(v);return dict(samples=len(v),p50=v[math.ceil(len(v)*.5)-1],p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1],sum=sum(v))if v else None
previous=bind(base/'current-presentation-queue-progress-stkqek0_/result.json');verify(read(previous)['hashes'])
entries=[('current-phases','studio-presentation-phases/run-b5Gqpo',1),('candidate-lifecycle','certificate-direct-unpack/run-KVnR0A',1),('candidate-window','gpu-morph-production-window/run-IDfTpr',2),('candidate-input','input-diagnostics-off/run-U46owa',1),('restored-input','input-diagnostics-off/run-ITtkuX',1),('archived-candidate-replay','certificate-direct-unpack/run-wx98Pf',1)]
gates=[]
for label,folder,count in entries:
    p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
    assert g['status']=='PASS'and len(g['cases'])==count and all(c['status']=='PASS'for c in g['cases'])
    assert not g['failures']and not g['skips']and not g['changedInputs'];verify(g['hashes']);verify(g['artifactHashes'])
    gates.append(dict(label=label,path=str(p),scope=g['scope'],cases=g['cases']))
detail=lambda label:next(g for g in gates if g['label']==label)['cases'][0]['details']
for label in ['candidate-lifecycle','archived-candidate-replay']:
    d=detail(label);assert len(d['faults'])==12 and len(d['cases'])==10 and d['allocated']==d['deleted']and not d['ownedAfterClose']
    assert all(v['actualGpuBytes']==v['report']['residentGpuPayloadBytes']for v in d['accounting'])
    assert any(t['vertices']%256 for t in d['transfers'])and any(t['vertices']%256==0 for t in d['transfers'])
    for t in d['transfers']:
        assert len(t['uploads'])==1 and t['uploads'][0]['direct']==(t['vertices']%256==0)
        assert t['copies']==([]if t['vertices']%256==0 else[t['vertices']*64])
measurements=[]
for label in ['candidate-input','restored-input']:
    raw=bind(detail(label)['raw']);a=read(bind(raw.parent/'input-latency-analysis.json'));verify(a['hashes'])
    assert a['budget']=='FAIL'and a['warmup']['tick']>=600 and a['warmup']['drained']and len(a['negativeControls'])==5 and a['upperBoundMs']['samples']==120
    measurements.append(dict(label=label,raw=str(raw),upperBoundMs=a['upperBoundMs'],budget=a['budget'],commits=a['commits'],negativeControls=a['negativeControls']))
assert [round(m['upperBoundMs']['p95'],4)for m in measurements]==[112.6509,100.8041]
phasepath=bind(base/'studio-engine-profile-prepared-zN07yF/capture-QJE84T/presentation-phases.json');phases=read(phasepath)
def validate_phases(p):
    assert len(p['rows'])==128
    for row in p['rows']:
        assert math.isfinite(row['elapsedMs'])and row['elapsedMs']>=0 and math.isfinite(row['waitMs'])and row['waitMs']>=0
        assert all(math.isfinite(v)and v>=0 for group in['phases','subcosts']for v in row[group].values())
        assert abs(sum(row['phases'].values())-row['elapsedMs'])<1e-6
validate_phases(phases);negative=[]
for name,mutate in [('missing-row',lambda p:p['rows'].pop()),('nonfinite-cpu',lambda p:p['rows'][0].__setitem__('elapsedMs',float('nan'))),('negative-wait',lambda p:p['rows'][0].__setitem__('waitMs',-1)),('wrong-phase-sum',lambda p:p['rows'][0]['phases'].__setitem__('completion',12345))]:
    bad=copy.deepcopy(phases);mutate(bad)
    try:validate_phases(bad)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
rows=phases['rows'];phaseSummary={key:stats([row[key]for row in rows])for key in['elapsedMs','waitMs']}
for group in['phases','subcosts']:phaseSummary[group]={key:stats([row[group].get(key,0)for row in rows])for key in sorted({k for row in rows for k in row[group]})}
pr=read(bind(phasepath.parent/'result.json'));assert pr['status']=='PASS'and pr['retirement']==dict(checked=13,alive=[])and pr['exit']==dict(code=0,signal=None)and pr['measurement']['overload']is None
assert phases['work']['gpu']['certificateFallbacks']==0 and phases['work']['gpu']['certificateSubmissions']==158
contracts=[bind(root/'docs/development/contracts'/name)for name in ['N08-CURRENT-COPY-PRESENTATION-COST.json','N08-CERTIFICATE-DIRECT-UNPACK.json']]
restoration=read(bind(base/'certificate-direct-unpack-before-a4d3msx8/restoration.json'));assert sha(bind(restoration['source']['path']))==restoration['source']['sha256']
for row in read(contracts[0])['sources']:assert sha(bind(root/row['path']))==row['sha256']
for p in base.glob('certificate-direct-unpack-*.log'):bind(p)
for p in base.glob('current-copy-phases-*.log'):bind(p)
for name in ['check-certificate-direct-unpack.mjs','certificate-direct-unpack-probe.mjs']:bind(root/'scripts/engine-product'/name)
bind(__file__)
report=dict(identity='n08-certificate-direct-unpack-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='DIRECT_SOURCE_UPLOAD_FUNCTIONAL_BUT_INPUT_NOT_IMPROVED_EXACT_PRODUCTION_RESTORED',previous=str(previous),contracts=list(map(str,contracts)),gates=gates,measurements=measurements,phaseSummary=phaseSummary,phaseNegativeControls=negative,restoration=restoration,archivedSourceSubstitutions=substitutions,findings=[
 'Current unchanged certificate/COPY mixed window:15seconds,bounded128completed phase rows,955native commits,637complete and301pending drawcallbacks,normal13ownerretirement,nooverload. CPU transactionP9516.5ms excludes suspendedwaitP9523.7ms; resources/camera8.8ms,shadowcaster2.4ms,main3.0ms. Nested selected-output acquisition4.0ms andanimationbinding4.9ms overlap phases andcannotbeadded.158certificate refreshes,noCPUfallback,20224certified outputs. This isdiagnostic,not fullframequalification.',
 'Distinct experiment removes one whole-source GPU copy only when vertex count exactly fills256vertex texture rows. Direct PIXEL_UNPACK_BUFFER binds the alreadyowned source; partial rows keep original padded staging. No allocation/accounting/budget/validation/polling/quality change. Staging remainsallocated forfallback. Actual transfer observer verifies sourceidentity,extent,offset andzeroalignedcopy oroneexactpartialcopy.',
 '12constructor/link/compile faults,10actualGPU lifecycle/error/cache/CPUfallback cases andexactGPUbytes pass. Game/Scene2case fullPNG/picking/idle/resize/device gate passes. Typecheck andoxlint pass. Originalpartial-row andpendingcache/new-row lifetime retained.',
 'Original600warmup/120input collector: candidateP95112.6509ms FAIL100ms; byte-restoredadjacentcontrol100.8041ms FAIL. Bothcompletepixel/input/ledger/audio/13retirement and5corruptioncontrols pass. No established end-to-end benefit; production owner restored exactly. One paired run doesnot prove universalregression. Earlier97.9275ms pass is notstable qualification.',
 'Candidate owner andoriginaltest runner archived. Test wrapper now replaysfrozen candidate byexplicit esbuild source resolution andhash,withactual12fault/10case replay passing. Itcannot be mistaken for currentproductiondirectupload. No additionalproductfeature retained fromthisexperiment.',
 'No-flicker settings andconditionalcertificate/COPY production remain.20/27tasksDONE,N08-02IMPLEMENTING,allthreeacceptanceNOT_RUN;hearing/admin/device deferrals unchanged.'
 ],next='Do not repeat direct-source upload, static-matrix plans, pending/ready input replacement, or main/animation overlap variants without new causal evidence. Current ordinary restored inputP95100.8041ms stillfails; historical97.9275ms remains one narrowpass. Use current phase attribution to examine recurring resource/admission preparation in ordinary sustained windows, with source-bound V8 samples only if needed to select a distinct mechanism. In parallel scope of N08-02 acceptance (sequential measurements), establish remaining preset/host native60Hz evidence; one mixed Studio window does not cover all required profiles. Preserve actual GPU/compositor/input boundaries, original budgets and all failures.',hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='certificate-direct-unpack-progress-',dir=base));result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance']);shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('当前证书/COPY普通窗口15秒阶段归因：128完整事务CPU P95 16.5ms、挂起等待23.7ms，资源/相机8.8ms、阴影准备2.4ms、主绘制3.0ms；嵌套输出获取4.0ms不叠加。158证书刷新、20224输出、零CPU回退，955原生提交和13所属进程回收。试验仅整256顶点行直接绑定源PBO，部分行保留中转；实际计数验证省去整批复制但保持所有预算和校验。12故障/10实际GPU场景、Game/Scene两场景、类型/oxlint通过；120普通输入候选112.6509ms、逐字恢复相邻对照100.8041ms均FAIL100ms，无整体收益，生产已恢复。候选及原测试存档，冻结重放通过；原97.9275ms单次通过不宣称稳定资格。4阶段负控及两轮各5输入负控通过，不推进整项验收。')
task['implementation']['remaining'][0]=report['next'];planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),hashes=len(hashes),gates=len(gates))))
