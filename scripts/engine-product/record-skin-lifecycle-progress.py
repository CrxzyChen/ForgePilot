"""Retain production integration failures, withdrawal, lifetime fix and current timing."""
import datetime, hashlib, json, pathlib, shutil, tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
cache={}
def sha(p):
    p=pathlib.Path(p);stat=p.stat();key=(str(p),stat.st_mtime_ns,stat.st_size)
    if key not in cache:
        with p.open('rb')as f:cache[key]=hashlib.file_digest(f,'sha256').hexdigest()
    return cache[key]
hashes={};archives={};substitutions=[]
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
for folder in ['gpu-summary-before-ydvqe3i_','gpu-poll-isolation-before-n16hn2p8','gpu-poll-isolation-withdrawn-bbf8prou','gpu-morph-before-wrx5zkgv','gpu-morph-integration-before-3lhdx9k8']:
    for p in (base/folder).rglob('*'):
        if p.is_file():archives[sha(p)]=bind(p)
def verify(mapping):
    for p,h in mapping.items():
        if pathlib.Path(p).is_file()and sha(p)==h:bind(p)
        else:
            assert h in archives,(p,h)
            row=dict(source=p,sha256=h,snapshot=str(bind(archives[h])))
            if row not in substitutions:substitutions.append(row)
previous=bind(base/'gpu-morph-progress-1y40nzb0/result.json');verify(read(previous)['hashes'])
entries=[
 ('pending-last-lease-baseline','skin-pending-last-lease/run-XxGiQz',0,1),
 ('integrated-last-lease','skin-pending-last-lease/run-pXIihr',1,1),
 ('original-budget-failure','controller-instanced-output/run-M4AWyX',0,1),
 ('located-budget-failure','morph-ordinary-original-pool/run-sSDgVt',0,1),
 ('versioned-budget-and-original-fields','morph-ordinary-original-pool/run-9vxQMG',1,1),
 ('production-integration-initial','gpu-morph-production/run-rBLydO',1,1),
 ('production-integration-final','gpu-morph-production/run-Maoh2L',1,1),
 ('integrated-actual-window','gpu-morph-production-window/run-DEW4Ce',2,2),
 ('candidate-ordinary-input','input-diagnostics-off/run-UWQxP3',1,1),
 ('disabled-certificate-control','input-diagnostics-off/run-JfPxYu',1,1),
 ('final-original-pool-unchanged-assertions','controller-instanced-output/run-vfFred',1,1),
 ('final-last-lease','skin-pending-last-lease/run-qu7okm',1,1),
 ('final-mixed-cancel-stale-close-device','skin-pending-lifecycle/run-lyGA37',1,1),
 ('final-actual-window','skin-pending-lifecycle-window/run-2Dyuq9',2,2),
 ('final-ordinary-input','input-diagnostics-off/run-C80LTD',1,1),
 ('final-cpu-diagnostic','input-minimal-cpu/run-b53AmP',1,1),
]
gates=[]
for label,folder,passing,total in entries:
    p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
    assert len(g['cases'])==total and sum(c['status']=='PASS'for c in g['cases'])==passing
    assert g['status']==('PASS'if passing==total else'FAIL') and len(g['failures'])==total-passing
    assert not g['skips'] and not g['changedInputs'];verify(g['hashes']);verify(g['artifactHashes'])
    gates.append(dict(label=label,path=str(p),status=g['status'],scope=g['scope'],cases=g['cases'],failures=g['failures']))
detail=lambda label:next(g for g in gates if g['label']==label)['cases'][0]['details']
prod=detail('production-integration-final');assert len(prod['faults'])==12 and len(prod['cases'])==10
assert prod['allocated']==prod['deleted'] and prod['ownedAfterClose']==0
assert all(a['actualGpuBytes']==a['report']['residentGpuPayloadBytes']for a in prod['accounting'])
life=detail('final-mixed-cancel-stale-close-device');assert len(life['cases'])==5 and life['allocated']==life['deleted'] and life['ownedAfterClose']==0
original=detail('final-original-pool-unchanged-assertions');assert original['actualFieldsCompared']==3145728 and original['multichunkFieldsCompared']==6291456
assert len(original['cases'])==10 and original['ownedAfterClose']==0
measurements=[]
for label in ['candidate-ordinary-input','disabled-certificate-control','final-ordinary-input']:
    d=detail(label);raw=bind(d['raw']);analysis=bind(raw.parent/'input-latency-analysis.json');a=read(analysis);verify(a['hashes'])
    assert a['upperBoundMs']['samples']==120 and len(a['negativeControls'])==5
    assert a['warmup']['tick']>=600 and a['warmup']['drained']
    measurements.append(dict(label=label,raw=str(raw),analysis=str(analysis),budget=a['budget'],upperBoundMs=a['upperBoundMs'],commandMs=a['commandMs'],commits=a['commits']))
assert [m['budget']for m in measurements]==['FAIL','PASS','FAIL']
assert [round(m['upperBoundMs']['p95'],4)for m in measurements]==[103.2827,96.6836,110.3313]
cpu=bind(base/'input-capture-page-prepared-vFVGEQ/capture-h9onYL/renderer-cpu-analysis.json');profile=read(cpu);verify(profile['bindings'])
assert profile['samples']==10586
withdrawal=bind(base/'gpu-morph-integration-before-3lhdx9k8/withdrawal.json');finalPool=bind(root/'studio/electron/renderer/selected-skin-output-pool.ts')
assert sha(finalPool)==read(withdrawal)['finalPoolSha256']
assert 'SkinOutputCertificate'not in finalPool.read_text(encoding='utf8') and not(root/'studio/electron/renderer/skin-output-certificate.ts').exists()
assert sha(root/'studio/electron/renderer/webgl-animated-model-resource.ts')==sha(base/'gpu-morph-integration-before-3lhdx9k8/webgl-animated-model-resource.ts')
for prefix in ['gpu-morph-production','gpu-morph-control','gpu-morph-original','skin-pending','skin-lifecycle']:
    for p in base.glob(prefix+'*.log'):bind(p)
for name in ['check-skin-pending-last-lease.mjs','check-skin-pending-lifecycle.mjs','skin-pending-lifecycle-probe.mjs','check-skin-pending-lifecycle-window.mjs','check-gpu-morph-production.mjs','gpu-morph-production-probe.mjs','check-gpu-morph-production-window.mjs','check-gpu-morph-original-pool.mjs']:bind(root/'scripts/engine-product'/name)
bind(root/'docs/development/contracts/N08-GPU-MORPH-ORDINARY-INTEGRATION.json');bind(root/'docs/development/contracts/N08-GPU-MORPH-POOL-BUDGET-TEST.json');bind(__file__)
out=pathlib.Path(tempfile.mkdtemp(prefix='skin-lifecycle-progress-',dir=base))
report=dict(identity='n08-skin-lifecycle-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='PENDING_INPUT_LIFETIME_FIXED_CERTIFICATE_WITHDRAWN_INPUT_NOT_STABLY_QUALIFIED',previous=str(previous),gates=gates,measurements=measurements,cpuAnalysis=str(cpu),archivedSourceSubstitutions=substitutions,
 findings=[
  'User explicitly confirmed no whole-Studio flicker. Preserve desynchronized:false, preserveDrawingBuffer:true, DYNAMIC_READ, original two prechecks, GL checks/fences/timeouts, workload and budgets. No UI redesign, install, publish or restart of the user client.',
  'Integrated the conservative actual morph certificate under the existing ordinary pool fence, with no extra fence or publication path. Production-owner exact GPU payload matched actual Buffer/Texture allocations at cold pending, overlap, warm, reclaim/fallback, rollback and rebuild. CPU arrays charged49172B plus pending metadata; constructor10allocation+compile/link failures (12) freed all resources. Actual128-output late valid uncertainty uses original full CPU, invalid output and silent/partial read/draw/pack never publish.',
  'Original unmodified budget test failed because its allowance included optional8470528B cache storage. Preserve both failed runs and original assertions. Frozen versioned fixture excludes optional cache from the rejection allowance; separate positive test proves original allowance reclaims cache and uses unchanged full CPU. These experimental budget changes are not needed or adopted in final production: unmodified original pool gate passes again after withdrawal.',
  'Actual integrated Game/Scene window gate passes exact frozen-reference PNG, pointer/picking, idle5200ms, resize, device-loss/restoration, nonblocking readiness and zero owned resources. This establishes functionality only. Ordinary unprofiled candidate P95103.2827ms fails100ms; same lifetime fixes with certificate disabled control96.6836ms passes once. No established ordinary benefit: entire certificate integration removed, owner archived, original animated-resource counters restored. Frozen integration can be replayed by the explicitly labelled archived test adapter.',
  'A separate pre-existing production bug was reproduced before integration: releasing the last old output lease while a new pose is pending freed its input/influence buffer. Final production now pins input kernels and privately leases cached rows through pending success/failure/cancel; retirement releases each exactly once and charges pins inside existing budgets. Original failed baseline retained. Final actual128-output mixed cached/new rows, all external old leases released, cancel/stale/close, pending device loss and actual rebuild pass with exact live GPU accounting and zero resources.',
  'Final production keeps only lifetime repair. Original unchanged10case gate compares3145728fields plus6291456multi-chunk fields; range tests retain partial1535corner-row boundaries, allocation failure, original budget rejection and all cleanup. Final last-lease and2case Game/Scene window gates pass. Typecheck and project oxlint pass; an initial mistaken ESLint invocation failed because this repository uses oxlint, retained in log and not counted as a code-check pass.',
  'Final exact-source ordinary120input repeat P95110.3313ms fails100ms despite the earlier disabled-certificate96.6836ms pass. All three collections have full pixels, order, ledger, audio/retirement and five analysis negative controls. Single passing control does not establish stable input qualification or a causal performance benefit from the lifetime repair.',
  'Fresh diagnostic-only renderer CPU capture:10586samples over14754.182ms. Mapped owners include webgl3d renderer1038.085sampledms, numeric cache713.842, native publication591.938, runtime port576.948, controller fence563.956 and GC618.643. These are sampling attribution, not exact function durations or causal input phases. Profiled111.9803ms input is diagnostic, not ordinary qualification. No GL validation removal, speculative numeric shortcuts or old rejected experiments reintroduced.',
 ],next='Investigate final-source ordinary input tail variability and current main-renderer/numeric-cache/publication critical path with bounded causal evidence before choosing another change. Do not repeat rejected certificate integration or claim isolated GPU reduction as ordinary improvement. Preserve final pending-input/cache-row lifetime fix and no-flicker settings. N08-02 full frame/throughput/device qualification remains separate; no acceptance marked complete.',
 limitations=['N08-02 remains IMPLEMENTING; all3acceptance NOT_RUN,20/27 tasks DONE.','Actual listening remains deferred by user; promised administrator terminal is not yet actual heap privilege evidence.','Original external READ-shadow/TF platform failure and hardware measurement deferrals retained.','Input measurement is Workbench command through composed PNG receipt/decode including observation cost, not physical keyboard or scanout.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('用户确认整窗无闪烁。完成GPU morph证明普通池集成及预算/故障/真实Game与Scene验证，但普通120输入候选P95 103.2827ms、关闭证明对照96.6836ms，未建立收益，整项优化撤回并留档。独立修复已复现的pending新姿态期间释放最后旧lease导致输入缓冲提前销毁：保留pending input与缓存row私有引用，预算计入持有成本，成功/取消/过期/关闭/设备恢复释放归零。原始未修改10项池校验与大批字段、五组新生命周期和Game/Scene截图门槛通过。最终生产复测P95 110.3313ms仍超100ms，不以单次对照PASS宣布稳定达标；三轮完整采集及各五项反例均有效。当前源码CPU采样10586点指向绘制/数值缓存/发布处理，仅诊断不作资格。类型与oxlint通过，保留听音/管理员终端/设备边界。')
task['implementation']['remaining'][0]=report['next']
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
