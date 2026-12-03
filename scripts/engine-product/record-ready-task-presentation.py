"""Preserve two rejected early-presentation policies and exact production restoration."""
import datetime, hashlib, json, pathlib, shutil, tempfile

root=pathlib.Path.cwd(); base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
hashes,archives,substitutions={},{},[]
def sha(p):
    with pathlib.Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
for name in ['ready-task-present-before-fbufyc12','ready-task-slot-before-v5kbkcue','ready-task-continuation-before-jk2lc8ki','ready-task-window-adapter-42DwG2']:
    for p in (base/name).iterdir():
        if p.is_file():archives[sha(p)]=str(bind(p))
def verify(rows):
    for name,h in rows.items():
        p=pathlib.Path(name)
        if p.is_file() and sha(p)==h:bind(p)
        else:
            assert h in archives,(name,h)
            row=dict(source=name,sha256=h,snapshot=str(bind(archives[h])))
            if row not in substitutions:substitutions.append(row)
previous=bind(base/'private-patch-owner-progress-jgmswkh8/result.json');verify(read(previous)['hashes'])
contracts=[bind(root/'docs/development/contracts'/n)for n in ['N08-READY-TASK-PRESENTATION.json','N08-READY-TASK-OBSERVER.json','N08-READY-TASK-RAF-CONTINUATION.json']]
restorationPath=bind(base/'ready-task-continuation-before-jk2lc8ki/restoration.json');restoration=read(restorationPath)
for row in restoration['restored']:assert sha(bind(row['path']))==sha(bind(row['snapshot']))==row['sha256']
for row in restoration['candidate']:assert sha(bind(row['snapshot']))==row['sha256']
assert read(bind(restorationPath.parent/'failure-retirement-check.json'))['alive']==[]
entries=[
 ('slot-unit','ready-task-presentation/run-v3Tele','PASS',4),
 ('slot-original-scheduler','presentation-scheduler/run-gYIE56','PASS',3),
 ('slot-original-owner','viewport-scheduler-owner/run-NZhLtT','PASS',2),
 ('slot-original-early-start','early-candidate-scheduler/run-geQlhT','PASS',2),
 ('raf-unit','ready-task-raf-continuation/run-ZJkdg2','PASS',4),
 ('raf-original-scheduler','presentation-scheduler/run-6JfjS7','PASS',3),
 ('raf-original-owner','viewport-scheduler-owner/run-kgeodU','PASS',2),
 ('raf-original-early-start','early-candidate-scheduler/run-xlZU8l','PASS',2),
 ('slot-archived-unit','ready-task-presentation/run-wuFDJO','PASS',4),
 ('raf-archived-unit','ready-task-raf-continuation/run-SAoezc','PASS',4),
 ('original-observer-failed','ready-task-window/run-7pw2np','FAIL',2),
 ('slot-window','ready-task-window/run-QdMiZz','PASS',2),
 ('raf-window','ready-task-window/run-bS7q4R','PASS',2),
 ('archived-composition-failed','ready-task-window/run-snP0kW','FAIL',2),
 ('slot-input-1','input-diagnostics-off/run-1iVgfS','PASS',1),
 ('slot-input-2','input-diagnostics-off/run-TpoNGF','PASS',1),
 ('raf-input-1','input-diagnostics-off/run-QO8GC7','PASS',1),
 ('raf-input-2','input-diagnostics-off/run-OcEWlr','PASS',1),
 ('restored-input','input-diagnostics-off/run-XJczyy','PASS',1),
]
gates=[]
for label,folder,status,count in entries:
    p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
    assert g['status']==status and len(g['cases'])==count and not g['skips'] and not g['changedInputs']
    if status=='PASS':assert not g['failures']and all(c['status']=='PASS'for c in g['cases'])
    else:assert len(g['failures'])==1 and g['cases'][1]['status']=='PASS'
    verify(g['hashes']);verify(g['artifactHashes'])
    gates.append(dict(label=label,path=str(p),scope=g['scope'],status=g['status'],cases=g['cases'],failures=g['failures']))
detail=lambda label:next(g for g in gates if g['label']==label)['cases'][0]['details']
for label in ['slot-window','raf-window']:
    d=detail(label);assert d['taskPresentations']['game']>0 and d['taskPresentations']['scene']>0
    assert d['actualPngEqual']and d['pointerEqual']and d['devicePngEqual']and d['ownedAfterClose']==0
    p=d['asyncProbe'];assert p['fences']==p['deleted']and not p['errors']and p['blockingWaits']==p['readbacksBeforeReady']==p['ownedSyncs']==0
failures=[]
for folder,error in [('game-picking-check-TlMTKP','Pending mislabeled actual frame tick'),('game-picking-check-SkPyhu','Pending changed browser-composed frame')]:
    p=bind(base/folder/'game/studio-failure.json');r=read(p);assert error in r['error'];failures.append(dict(path=str(p),error=r['error']))
measurements=[]
for label in ['slot-input-1','slot-input-2','raf-input-1','raf-input-2','restored-input']:
    p=bind(detail(label)['raw']);raw=read(p);a=read(bind(p.parent/'input-latency-analysis.json'));verify(a['hashes'])
    assert a['budget']=='FAIL'and a['upperBoundMs']['samples']==120 and len(a['negativeControls'])==5
    assert raw['retirement']==dict(checked=13,alive=[])and raw['exit']==dict(code=0,signal=None)
    assert raw['optionalDiagnostics']==dict(fence='undefined',gpu='undefined',schedule='undefined',drawControl='undefined')
    assert raw['webglContext']['desynchronized']is False and raw['webglContext']['preserveDrawingBuffer']is True
    measurements.append(dict(label=label,path=str(p),analysis={k:v for k,v in a.items()if k!='hashes'}))
assert [round(m['analysis']['upperBoundMs']['p95'],4)for m in measurements]==[104.0566,104.8192,107.3394,111.2213,121.2196]
for name in ['ready-task-checks.json','ready-task-continuation-checks.json']:
    checks=read(bind(base/name));assert len(checks)==2 and all(c['exitCode']==0 for c in checks)
    for c in checks:
        if 'log'in c:assert sha(bind(c['log']))==c['sha256']
for p in base.glob('ready-task-*.log'):bind(p)
for n in ['check-ready-task-presentation.mjs','check-ready-task-raf-continuation.mjs','check-ready-task-window.mjs']:bind(root/'scripts/engine-product'/n)
bind(__file__)
report=dict(identity='n08-ready-task-presentation-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
 status='EARLY_TASK_PRESENTATION_REJECTED_EXACT_PRODUCTION_RESTORED',previous=str(previous),contracts=list(map(str,contracts)),
 gates=gates,measurements=measurements,restoration=restoration,observedFailures=failures,archivedSourceSubstitutions=substitutions,
 findings=[
  'First policy permits a ready warm task to call the existing complete draw and consume the next RAF slot. Second preserves ordinary RAF handling after early presentation. Both retain the original0/4ms two-task budget, whole-frame renderer, scope/resources/fences and no-flicker context settings. Cold/error/default scheduler paths remain unchanged. No input/candidate replacement or GPU main/animation overlap.',
  'Both4case scheduling matrices and original3scheduler+2owner+2early-start assertions pass. Reentrant requestPreparation is guarded in the second policy. Original first-policy tests now explicitly replay frozen first-policy source; second-policy tests explicitly replay frozen second-policy source.',
  'Initial window generator failed source binding before launching. First actual GPU window failed because the old lifecycle observer tracked RAF-only publication and missed task draws. A separate frozen observer contract adds timer publication observation while retaining all original pending-tick/composed-PNG/input/readback/retirement assertions. Both policies then passed2Game/Scene cases with actual task draws and complete pixel/pointer/device parity.',
  'A later explicit frozen candidate GPU replay FAILED Pending changed browser-composed frame. Preserve this real composition-stability failure; do not infer universal correctness from earlier passes or classify it as repaired. No additional rerun was used to hide it. The two failed GPU captures have no remaining processes identified by their owned capture paths; this is separate from13owner ordinary-input retirement.',
  'Ordinary120input windows: slot104.0566/104.8192ms FAIL; normal-RAF107.3394/111.2213ms FAIL100ms. All480input pixel/order/ledger/audio and13owner retirements plus5negative controls perwindow pass. Task versions commandACK P95about26.5..29.8ms. Overall latency benefit is not established.',
  'Scheduler, EngineViewport, unchanged renderer and original shared observer restored byte-for-byte. Prior private patch single-traversal production improvement retained. Restored current120input P95121.2196ms FAIL, commandACK17.6557ms and accepted capture observer38.8372ms. Later control is slower overall than candidates; variability prevents a causal performance-regression claim. The candidates remain rejected due to no budget qualification and observed composition failure.',
  'Typecheck/lint explicit exit0 receipts retained for both candidate revisions. No installation, packaging, publication or user-client restart.20/27DONE,N08-02IMPLEMENTING and all its acceptanceNOT_RUN. Device/audio/admin deferrals unchanged.',
 ],next='Keep exact restored RAF-only publication plus current private patch single traversal. Do not repeat ready-task presentation, ready/pending input replacement or main/animation overlap without new causal evidence. Current input stillfails100ms, and capture receipt cost varies; distinguish inputACK, completed drawing, composition and observer cost without relaxing the original budget or claiming physical latency. Prioritize a distinct reduction of recurring production work or a bounded current causal observation that selects it; complete remaining preset/repetition/full-frame/device acceptance with explicit limits.',hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='ready-task-presentation-progress-',dir=base));result=out/'result.json';result.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance']);shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('提前任务内整帧绘制两种策略均已排除：跳过后续RAF的两轮输入P95 104.0566/104.8192ms，保留RAF的107.3394/111.2213ms均FAIL100ms；两组各4调度及原7项断言通过。原窗口观察器仅跟踪RAF造成帧号假失败，补充任务观察后两组Game/Scene像素/输入/设备回收通过；但候选存档重放再次出现等待期间合成图像变化的真实失败，原样保留。生产调度、视口和原观察器逐字恢复，上一轮发布单次遍历保留。恢复对照P95 121.2196ms仍FAIL；ACK17.6557ms、采集38.8372ms，波动不支持简单性能因果结论。共5轮600输入、每轮5负控/13回收完整；不推进资格。')
task['implementation']['remaining'][0]=report['next'];planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(result),hashes=len(hashes),gates=len(gates),ordinaryInputs=600,production='EXACT_RESTORED',inputQualification='NOT_MET')))
