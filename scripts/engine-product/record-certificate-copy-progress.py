"""Bind the causal cohort, preserved failures, COPY integration and ordinary evidence."""
import datetime,hashlib,json,pathlib,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
cache={};hashes={};archives={};substitutions=[]
def sha(p):
    p=pathlib.Path(p);s=p.stat();key=(str(p),s.st_mtime_ns,s.st_size)
    if key not in cache:
        with p.open('rb')as f:cache[key]=hashlib.file_digest(f,'sha256').hexdigest()
    return cache[key]
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
for folder in ['gpu-summary-before-ydvqe3i_','gpu-poll-isolation-before-n16hn2p8','gpu-poll-isolation-withdrawn-bbf8prou','gpu-morph-before-wrx5zkgv','gpu-morph-integration-before-3lhdx9k8','certificate-copy-ordinary-trial-7h1j65_a','certificate-copy-integration-before-2up8h2ie']:
    for p in (base/folder).rglob('*'):
        if p.is_file():archives[sha(p)]=bind(p)
def verify(mapping):
    for p,h in mapping.items():
        if pathlib.Path(p).is_file()and sha(p)==h:bind(p)
        else:
            assert h in archives,(p,h)
            row=dict(source=p,sha256=h,snapshot=str(bind(archives[h])))
            if row not in substitutions:substitutions.append(row)
previous=bind(base/'skin-lifecycle-progress-3330h613/result.json');verify(read(previous)['hashes'])
entries=[
 ('causal-warmup-overload','input-causal-timeline/run-ICRsyA',0,1),
 ('causal-full120','input-causal-timeline/run-Jh9lk8',1,1),
 ('copy-isolated-lifetime','gpu-certificate-copy/run-Ss2fPD',1,1),
 ('copy-isolated-triplets','gpu-certificate-copy-pairs/run-Idoffm',1,1),
 ('unconditional-copy-trial-window','gpu-morph-production-window/run-vMOiFK',2,2),
 ('unconditional-copy-trial-input','input-diagnostics-off/run-Gw3KI0',1,1),
 ('restored-control-input','input-diagnostics-off/run-C0xnnY',1,1),
 ('conditional-integration-lifetime','certificate-copy-integration/run-xsXAwi',1,1),
 ('conditional-original-pool','morph-ordinary-original-pool/run-3rw0mn',1,1),
 ('conditional-capacity-READ','morph-ordinary-original-pool/run-nMtuSB',1,1),
 ('conditional-actual-window','gpu-morph-production-window/run-BQ99J8',2,2),
 ('conditional-ordinary-input','input-diagnostics-off/run-LGdfUD',1,1),
 ('conditional-pending-lifecycle','skin-pending-lifecycle/run-E9vVAP',1,1),
 ('conditional-sustained-mixed','studio-engine-profile-window/run-kIWrFE',1,1),
]
gates=[]
for label,folder,passing,total in entries:
    p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
    assert len(g['cases'])==total and sum(c['status']=='PASS'for c in g['cases'])==passing
    assert g['status']==('PASS'if passing==total else'FAIL')and len(g['failures'])==total-passing
    assert not g['skips']and not g['changedInputs'];verify(g['hashes']);verify(g['artifactHashes'])
    gates.append(dict(label=label,path=str(p),status=g['status'],scope=g['scope'],cases=g['cases'],failures=g['failures']))
detail=lambda label:next(g for g in gates if g['label']==label)['cases'][0]['details']
failed=read(bind(base/'input-capture-page-prepared-5ybLz1/capture-X66ijR/result.json'))
assert failed['status']=='FAIL'and not failed['inputs']and failed['failedRuntime']['hostScheduleOverload']['tick']==400
assert failed['failedRuntime']['hostScheduleOverload']['initialDebtNs']==103735267
assert failed['diagnosticFailure']['trace']['rows']==[]
assert failed['cleanupExit']['code']==0
causalPath=bind(base/'input-capture-page-prepared-5ybLz1/capture-c1prg8/input-causal-analysis.json');causal=read(causalPath);verify(causal['hashes'])
assert len(causal['cohort'])==120 and len(causal['negativeControls'])==6
assert causal['summary']['inputsWithOldPublications']==41 and causal['summary']['warmStartsAttributed']==112
assert causal['summary']['fenceRoles']['controller-output']['count']==177 and causal['summary']['fenceRoles']['main-draw']['count']==663
general=bind(causalPath.parent/'input-latency-analysis.json');verify(read(general)['hashes'])
triplets=detail('copy-isolated-triplets');assert triplets['pairs']==12 and triplets['warmup']==4 and triplets['fields']==1572864 and triplets['bounds']==1536
assert triplets['allocations']==triplets['deletions']and not triplets['ownedAfterClose']
for label in ['copy-isolated-lifetime','conditional-integration-lifetime']:
    d=detail(label);assert len(d['faults'])==12 and len(d['cases'])==10 and d['allocated']==d['deleted']and not d['ownedAfterClose']
    assert all(v['actualGpuBytes']==v['report']['residentGpuPayloadBytes']for v in d['accounting'])
original=detail('conditional-capacity-READ');assert original['actualFieldsCompared']==3145728 and original['multichunkFieldsCompared']==6291456 and len(original['cases'])==10
partial=next(v for v in original['rangeCases']if isinstance(v,dict));assert partial['fields']==6287360 and partial['ownedAfter']==0
pending=detail('conditional-pending-lifecycle');assert len(pending['cases'])==5 and pending['allocated']==pending['deleted']and not pending['ownedAfterClose']
measurements=[]
for label in ['unconditional-copy-trial-input','restored-control-input','conditional-ordinary-input']:
    d=detail(label);raw=bind(d['raw']);analysis=bind(raw.parent/'input-latency-analysis.json');a=read(analysis);verify(a['hashes'])
    assert a['warmup']['tick']>=600 and a['warmup']['drained']and a['upperBoundMs']['samples']==120 and len(a['negativeControls'])==5
    measurements.append(dict(label=label,raw=str(raw),analysis=str(analysis),budget=a['budget'],upperBoundMs=a['upperBoundMs'],commandMs=a['commandMs'],commits=a['commits']))
assert [m['budget']for m in measurements]==['FAIL','FAIL','PASS']
assert [round(m['upperBoundMs']['p95'],4)for m in measurements]==[104.8769,119.3715,97.9275]
sustained=detail('conditional-sustained-mixed');assert sustained['commits']==6002 and sustained['drawCallbacks']==4200
assert len(sustained['segments'])==6 and all(59.99<v['commitsPerSecond']<60.01 for v in sustained['segments'])
assert len(sustained['negativeControls'])==12 and sustained['normalExit']
assert sustained['commitWindow']['intervals']==3600 and sustained['drawWindow']['samples']==3600
contracts=[]
for name in ['N08-INPUT-CAUSAL-TIMELINE.json','N08-GPU-CERTIFICATE-COPY-FEASIBILITY.json','N08-CERTIFICATE-COPY-INTEGRATION.json']:
    contracts.append(str(bind(root/'docs/development/contracts'/name)))
for name in ['prepare-input-causal-timeline.mjs','capture-input-causal-timeline.mjs','analyze-input-causal-timeline.py','check-gpu-certificate-copy.mjs','check-gpu-certificate-copy-pairs.mjs','gpu-certificate-copy-pairs-probe.mjs','check-certificate-copy-integration.mjs','certificate-copy-integration-probe.mjs','check-gpu-morph-original-pool.mjs']:bind(root/'scripts/engine-product'/name)
production=[]
for name in ['selected-skin-output-pool.ts','skin-output-certificate.ts','webgl-animation-skinner.ts','webgl-animated-model-resource.ts']:
    p=bind(root/'studio/electron/renderer'/name);production.append(dict(path=str(p),sha256=sha(p)))
for prefix in ['input-causal','gpu-certificate-copy','certificate-copy-']:
    for p in base.glob(prefix+'*.log'):bind(p)
bind(__file__);out=pathlib.Path(tempfile.mkdtemp(prefix='certificate-copy-progress-',dir=base))
report=dict(identity='n08-certificate-copy-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='CONDITIONAL_CERTIFICATE_COPY_INTEGRATED_CURRENT120_INPUT_PASS_FULL_PRESENTATION_PENDING',previous=str(previous),contracts=contracts,gates=gates,production=production,measurements=measurements,causalAnalysis=str(causalPath),sustainedMixed=sustained,archivedSourceSubstitutions=substitutions,
findings=[
 'Full120 causal trace uses existing callbacks/fence polls only. Initial run actually paused at tick400 with103735267ns scheduling debt before trace/input sampling; zero inputs, no trace rows, normal cleanup exit0, failure retained. Identical independent repeat captures all120 inputs and12969bounded events without overflow. Six analysis negative controls protect cohort association.41/120 inputs publish one old frame after their input commit;112warm starts associated,8starts explicitly unattributed. Renderer command-to-input-commitP9539ms and commit-to-whole-publicationP9552.5ms. Observed controller fence completionP9531.6ms versus main11.2ms includes scheduling/READ-shadow work, never claimed GPU duration.',
 'Distinct combined experiment: archived conservative GPU certificate plus COPY source arena, while certificate pack remains READ. This differs from the earlier rejected non-READ/full3MiBCPU validation and certificate/READ-only trials. Isolated128actual outputs compare1572864fields and1536bounds against original CPU. Twelve rotated triplets after4warmups: originalREAD totalP95212.5ms, certificateREAD27.2ms, certificateCOPY24.2ms; completionP95208.4/20.0/15.2ms. Microtiming alone did not authorize adoption.',
 'Isolated COPY retains12constructor/link/compile fault cases, actual late valid uncertainty fullCPU fallback, invalid rejection, silent/partial read/draw/pack rejection, budget cache reclaim and pending/cancel/device rebuild. All actual allocated GPU payload matches accounting and resources retire. Ordinary unconditional COPY trial passes Game/Scene PNG/picking/lifecycle, but120inputP95104.8769ms stillFAIL100ms; original production restored exactly before paired control119.3715msFAIL. Both failures retained.',
 'Production implementation now selects COPY only after existing certificate capacity/GPU/CPU/scratch budget admission succeeds. Private immutable arena usage participates in whole-spare reuse; mismatched old spare is retired, never rewritten while leased. Noncertificate, oversized and synchronous paths remain originalREAD. Certificate owner uses original pool fence, all-block proof before bounds mutation, complete originalCPU fallback for uncertainty and malformed-proof failure. No polling, timeout, tolerance, quality, load or renderer-context changes. Pending input/cache-row lifetime repair preserved.',
 'Final production12fault/10case gate verifies actualCOPY-to-READ-to-COPY transitions and exact GPU allocations, preserved old live rows, late invalid/valid fallback and zero resources. Original10case large-field gate passes3145728fields plus6291456multi-chunk fields, and6287360fields at1535corner partial-row boundaries; added actual BUFFER_USAGE assertions require all oversized outputs READ and zero certificate allocation. Five pending cache/input/cancel/stale/close/device tests and original2case Game/Scene PNG/picking/resize/device/nonblocking/cleanup gate pass. Typecheck and oxlint pass.',
 'Final exact-source ordinary diagnostics-off120input measurementP9597.9275ms PASS100ms after600warmup; maximum128.4063ms remains recorded. All pixels/input order/ledger/audio/retirement and5analysis negative controls pass. This establishes only the current mixed720p DPI1 command-to-composed-PNG upper-bound sample, not a statistical stability claim, other presets or physical keyboard/scanout.',
 'Same final source sustained mixed run records4200draw callbacks and6002native commits. After600warmup,3600native intervals average59.9999094commits/s and all6segments approximately60/s; simulationP953.6073ms. CPU draw callbackP959.8ms, but callback start cadenceP9543.9ms (maximum67.9ms). Twelve corruption controls and normal owned-process retirement pass. Native Tick throughput and CPU callback cost do not prove complete GPU/UI raster/compositor presentation; full-frame16.7ms remains unqualified.',
 'User-confirmed no-flicker context settings remain unchanged. No install/package/publish/user-client restart. Existing hearing/admin/device deferrals and the external READ-shadow/TF platform failure remain explicit.20/27tasksDONE; all3N08-02acceptance statuses remainNOT_RUN pending their full scope.'
],next='Preserve bounded certificateCOPY implementation and pending-input/cache-row ownership. Continue N08-02 with current-source presentation cadence/full-frame critical path: sustained native60Hz and CPU callback9.8ms are no longer the principal missing evidence, while callback startP9543.9ms and causal stale/new-candidate waits remain. Inspect actual submission/culling/batching and input-committed presentation scheduling before another change; do not repeat certificate microbenchmarks or remove original checks. Extend qualification across required hosts/presets/devices without replacing full frame by callback timing.',hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成120输入全时序归因：保留预热tick400/103.735267ms积欠过载失败；复测41次输入提交后仍发布旧帧，控制器/主画面栅栏观察完成P95为31.6/11.2ms，不冒充GPU执行时间。验证证书+COPY新组合并接入普通路径：仅容量与预算准入成功使用COPY，其余READ，按私有arena模式复用；保留现有fence、完整CPU回退、严格校验和pending引用。12故障/10生产场景、COPY/READ切换实际计数、原大批全字段与超容量READ、5生命周期、Game/Scene窗口均通过。无条件试验104.8769ms及恢复对照119.3715ms失败保留；最终有界实现120普通输入P95 97.9275ms通过100ms，仅当前混合720p/DPI1上界样本。持续窗口600预热/3600测量提交59.9999094次/秒，六段约60；CPU回调P95 9.8ms，但启动间隔P95 43.9ms，完整帧仍未合格。类型/oxlint通过，不提升整项验收。')
task['implementation']['remaining'][0]=report['next']
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
