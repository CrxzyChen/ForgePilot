"""Bind the retained stable-canvas change to real pixels, IPC and ordinary inputs."""
import datetime, hashlib, json, pathlib, tempfile
root=pathlib.Path.cwd(); base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract=root/'docs/development/contracts/N08-UI-STABLE-PRESENTER.json';spec=read(contract)
hashes={}; substitutions=[];seen=set()
def bind(p,h=None):
 p=pathlib.Path(p).resolve()
 if h and sha(p)!=h:
  assert p==pathlib.Path(spec['source']['path']) and h==spec['source']['sha256'],(str(p),h,sha(p))
  substitutions.append(dict(path=str(p),snapshot=spec['source']['snapshot'],sha256=h));p=pathlib.Path(spec['source']['snapshot'])
 assert h is None or sha(p)==h,(str(p),h)
 hashes[str(p)]=sha(p);return p
def bound(p):
 p=bind(p);r=read(p)
 if p in seen:return r
 seen.add(p)
 for field in ['hashes','artifactHashes','sourceHashes','projectHashes']:
  for path,h in r.get(field,{}).items():
   actual=bind(path,h)
   if actual.name=='prepared.json':bound(actual)
 return r
bind(contract);bind(spec['source']['snapshot'],spec['source']['sha256']);bind(spec['source']['path'])
gates=[]
for rel in ['ui-stable-presenter/run-bGCClY','ui2-paint-reuse-safety/run-pq1rzF','native-message-tasks/run-6hs9At','input-diagnostics-off/run-7DG4Or','input-diagnostics-off/run-H4RcfS','input-diagnostics-off/run-1lqd06']:
 p=root/'artifacts/engine-functional/N08'/rel/'result.json';g=bound(p)
 assert g['status']=='PASS' and not g['failures'] and not g['skips'] and all(c['status']=='PASS' for c in g['cases'])
 gates.append(dict(path=str(p),cases=g['cases']))
component=gates[0]['cases'][0]['details'];assert len(component['rows'])==3
assert sum(r['comparisons'] for r in component['rows'])==264
assert all(r['newMutations']==0 and r['oldMutations']==308 and r['copies']==2 and r['capacity']['peaks']['bytes']<=268435456 for r in component['rows'])
assert gates[1]['cases'][0]['details']['actualCases']==3
ipc=read(bind(gates[1]['cases'][0]['details']['receipt']));assert len(ipc['cases'])==3 and all(c['status']=='PASS' for c in ipc['cases'])
assert len(ipc['acks'])==2
samples=[]
for role,rel in [('candidate1','input-capture-page-prepared-bsK4Tz/capture-Q8fMD3'),('control','input-capture-page-prepared-EJ2i0q/capture-CNKuGs'),('candidate2','input-capture-page-prepared-bsK4Tz/capture-4fhHEO')]:
 folder=base/rel;r=read(bind(folder/'result.json'));a=bound(folder/'input-latency-analysis.json')
 assert r['status']=='PASS' and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[])
 assert r['webglContext']['preserveDrawingBuffer'] is True and r['webglContext']['desynchronized'] is False
 assert len(a['negativeControls'])==5 and r['optionalStageReports']=='NOT_ENABLED'
 samples.append(dict(role=role,raw=str(folder/'result.json'),analysis=str(folder/'input-latency-analysis.json'),upperBoundMs=a['upperBoundMs'],budget=a['budget'],retirement=r['retirement']))
control=samples[1]['upperBoundMs']['p95'];improvements=[control-s['upperBoundMs']['p95'] for s in [samples[0],samples[2]]]
assert all(v>=3 for v in improvements) and all(s['budget']=='PASS' for s in [samples[0],samples[2]])
diagnostics=[]
for role,rel in [('before','input-capture-page-prepared-1ExaaM/capture-SMHxRv'),('candidate','input-capture-page-prepared-lZs7P3/capture-hNObzJ')]:
 folder=base/rel;a=bound(folder/'native-message-tasks-analysis.json');f=bound(folder/'fence-callback-analysis.json')
 assert len(a['negativeControls'])==5 and len(f['negativeControls'])==9
 diagnostics.append(dict(role=role,path=str(folder/'native-message-tasks-analysis.json'),analysis=a))
before,after=[x['analysis'] for x in diagnostics];reduction=100*(1-after['browserMsPerLayerize']/before['browserMsPerLayerize']);assert reduction>=20
assert not any('native-ui2-pixels' in str(r) for r in after['invalidations'])
failed=[]
for rel in ['ui-stable-presenter/run-TkwcEp','ui-stable-presenter/run-19X2J7','ui-stable-presenter/run-i3pmp6','ui-stable-presenter/run-HBJJuA','ui2-paint-reuse-safety/run-wVT80v']:
 p=root/'artifacts/engine-functional/N08'/rel/'result.json';g=read(bind(p));assert g['status']=='FAIL'
 # Old failed source versions are not reclassified as current. Preserve their exact built artifacts.
 for path,h in g['artifactHashes'].items():bind(path,h)
 failed.append(dict(path=str(p),failures=g['failures'],sourceRevalidation='NOT_CURRENT_USE_ORIGINAL_GATE_AND_BUILT_ARTIFACTS'))
for p in base.glob('ui-stable-presenter-*.log'):bind(p)
for p in (base/'ui-stable-test-before-fix-n0_jx49f').iterdir():bind(p)
for name in ['check-ui-stable-presenter.ts','ui-stable-presenter-probe.ts','check-ui2-paint-reuse-safety.ts','prepare-ui-stable-presenter-control.mjs']:bind(root/'scripts/engine-product'/name)
for name in ['ui-stable-presenter-types-membership.log','ui-stable-presenter-lint-membership.log']:assert not (base/name).read_text(encoding='utf8').strip()
bind(pathlib.Path(__file__))
record=dict(identity='n08-ui-stable-presenter-progress/1',status='RETAINED_COMPONENT_IPC_AND_TWO_ORDINARY_INPUT_IMPROVEMENTS',qualification='N08_02_FULL_QUALIFICATION_NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),contract=str(contract),previous=spec['baseline'],implementation=spec['change'],gates=gates,ordinaryInputs=samples,improvementsMs=improvements,browserMsPerLayerize=dict(before=before['browserMsPerLayerize'],candidate=after['browserMsPerLayerize'],reductionPercent=reduction),diagnostics=diagnostics,failedGates=failed,
 checks=dict(passedGateCases=6,actualIpcCases=3,failedGateCases=5,pixelComparisons=264,composedPngPairs=24,secondVisibleCopyFailures=3,steadyDomMutationsBefore=924,steadyDomMutationsAfter=0,inputNegativeControls=15,diagnosticNegativeControls=28,typesExit=0,lintExit=0),
 failedAttempts=['Original IPC entry stopped at stale whole-workspace Rust receipt. Current adapter validates merged runtime/player build receipts and original UI binary/source assertions; it does not claim the old Rust regression is current.','First current IPC adapter checked each receipt before latest Player overrides and stopped. Corrected to the existing ordinary builder merged binding semantics.','Current IPC first real run lacked the now-required native UI process worker bundle. Added that ordinary worker; original reset/delta/failure assertions unchanged.','Component fixture initially emitted an unchanged membership order and focused a label; protocol correctly rejected both. Corrected fixture to legal button publications.','Canvas width/height attribute serialization order differed at DPR2. Preserved failures, clarified exact semantic attributes/children rather than meaningless attribute order; exact canvas pixels and composed PNG remain mandatory.','Probe overloaded drawImage typing and unbound method lint failed before correction; final types/lint pass.'],
 limitations=['First8 input diagnostic timings include instrumentation; categories overlap and are not additive. Message data getter remains a native-read upper bound, not pure deserializer CPU.','Ordinary numbers cover 120 inputs per run, mixed1198objects/32actors128parts,1280x720,DPI1 after600tick warmup; Electron capturePage PNG receipt/decode upper bound, not physical keyboard/scanout/photons.','Extra visible canvas is bounded by the original256MiB requested-pixel limit; peak browser/driver/RSS memory is not measured by this component test.','No change to synchronized preserved WebGL, RAF-only publication,0/4ms checks, workloads, quality or100ms/16.7ms budgets. No new human flicker acceptance claimed.','N08-02 remains IMPLEMENTING; complete-frame16.7ms, sustained/preset/DPI qualification, N08-01 privileged heap and N06 listening deferrals remain.'],sourceSubstitutions=substitutions,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='ui-stable-presenter-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('保留固定可见2D画布优化：完整离屏准备后复制，失败用上一帧缓冲恢复，新增缓冲计入原256MiB上限。3DPI共264画布比较/24对合成PNG、成员移除重建/DPI/焦点/可见性及3次第二可见复制失败恢复通过，稳定DOM插拔924→0；原IPC准备失败不确认、宿主退休和资源归零3场景通过。诊断每图层浏览器阶段1.109→0.672ms降39.40%，UI画布增删失效事件消失；消息读取75次34.301ms仍约0.457ms/次。普通候选/冻结对照/复测各120输入P95=99.2614/104.3471/97.4068ms，两次改善5.0857/6.9403ms且低于100ms，保留生产实现。类型/lint通过，保留5个失败门禁及过期Rust绑定/缺Worker/夹具错误，不冒充全套资格；同步保留WebGL和RAF-only无闪烁设置不变。')
task['implementation']['remaining'][0]='固定UI画布已进入普通生产路径，混合DPI1两轮输入P95为99.26/97.41ms，仍仅为120样本合成PNG上界，不能完成整项验收。继续测完整帧16.7ms、持续负载和其他剖面/DPI；保留现有无闪烁同步RAF与完整校验。下一次延迟定位优先区分React/接收函数内部原生工作、watcher残余和GC分配来源，消息首次读取约0.46ms/次，不把未归因残余称为驱动耗时。增加可见缓冲后的原生/RSS内存资格仍待测；听音和管理员堆采样暂缓保留。'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),bindings=len(hashes),improvementsMs=improvements,browserReductionPercent=reduction)))
