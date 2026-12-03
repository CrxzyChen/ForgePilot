"""Record exact dependency reuse checks and the withdrawn ordinary candidate."""
import datetime,hashlib,json,pathlib,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={};archives={};substitutions=[]
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
for folder in ['resource-dependency-before-p_4zopa1','resource-dependency-candidate-_miojdpi']:
    for p in (base/folder).rglob('*'):
        if p.is_file():archives[sha(p)]=bind(p)
def verify(mapping):
    for p,h in mapping.items():
        if pathlib.Path(p).is_file()and sha(p)==h:bind(p)
        else:
            assert h in archives,(p,h)
            row=dict(source=p,sha256=h,snapshot=str(bind(archives[h])))
            if row not in substitutions:substitutions.append(row)
contract=bind(root/'docs/development/contracts/N08-PRIVATE-RESOURCE-DEPENDENCIES.json');spec=read(contract)
previous=bind(root/spec['basis'])
restoration=read(bind(base/'resource-dependency-candidate-_miojdpi/restoration.json'))
for row in restoration['restored']:assert sha(bind(row['path']))==sha(bind(row['snapshot']))==row['sha256']
for row in restoration['archived']:assert sha(bind(row['snapshot']))==row['sha256']
for p in restoration['removedOwnNewFiles']:assert not(root/p).exists()
entries=[('unit','resource-dependency-reuse/run-Syi0aG',2),('native-port','resource-dependency-port/run-2rkcEG',1),('window','resource-dependency-window/run-JEtUmD',2),('candidate-input','input-diagnostics-off/run-aMDbZJ',1),('control-input','input-diagnostics-off/run-MxzNRJ',1)]
gates=[]
for label,folder,count in entries:
    p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
    assert g['status']=='PASS'and len(g['cases'])==count and all(c['status']=='PASS'for c in g['cases'])
    assert not g['failures']and not g['skips']and not g['changedInputs']
    verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(label=label,path=str(p),scope=g['scope'],cases=g['cases']))
unit=gates[0]['cases'];assert unit[0]['details']['avoidedFullComputations']==60 and unit[1]['details']['visitBudgetFallback']==66000
port=gates[1]['cases'][0]['details'];assert port['selectionWork']==dict(current=1,before=121)and port['fullStatesEqual']==121 and port['rows']==120 and port['frameNotifications']==163 and len(port['checks'])==21
assert port['portsClosed']and all(v==0 for v in port['transportResidency'].values())
w=gates[2]['cases'][0]['details'];assert w['actualPngEqual']and w['sceneRegionsEqual']and w['sameTickPixelChange']and w['devicePngEqual']and w['ownedAfterClose']==0
assert w['contentInstalls']==[10,11,11,11]and w['asyncProbe']['fences']==w['asyncProbe']['deleted']==12 and w['asyncProbe']['ownedSyncs']==0 and not w['asyncProbe']['errors']
windows=[]
for label,folder,p95 in [('candidate','input-capture-page-prepared-ppvfQD/capture-xs5SE5',110.8603),('control','input-capture-page-prepared-FX3idE/capture-g0Y37k',103.5979)]:
    folder=base/folder;raw=read(bind(folder/'result.json'));a=read(bind(folder/'input-latency-analysis.json'));verify(a['hashes'])
    assert a['budget']=='FAIL'and a['upperBoundMs']['samples']==120 and abs(a['upperBoundMs']['p95']-p95)<.001 and len(a['negativeControls'])==5
    assert a['causal']is None and raw['retirement']==dict(checked=13,alive=[])and raw['exit']==dict(code=0,signal=None)
    assert raw['webglContext']['desynchronized']is False and raw['webglContext']['preserveDrawingBuffer']is True
    assert raw['optionalDiagnostics']==dict(fence='undefined',gpu='undefined',schedule='undefined',drawControl='undefined')
    windows.append(dict(label=label,raw=str(folder/'result.json'),analysis={k:v for k,v in a.items()if k!='hashes'}))
control=read(bind(base/'resource-dependency-control-Hjv2bO/result.json'))
for r in control['sources']:assert sha(bind(r['candidate']))==r['candidateSha256']
for p in (base/'resource-dependency-control-Hjv2bO').iterdir():
    if p.is_file():bind(p)
for p in base.glob('resource-dependency-*.log'):
    if not p.name.endswith('-record.log'):bind(p)
for p in ['studio/electron/renderer/skin-output-numeric-kernel.ts','studio/electron/renderer/selected-skin-output-pool.ts','docs/architecture/0027-framework-owned-runtime-performance.md','docs/development/contracts/N08-RENDER-PORT-FIELDS.json','docs/development/contracts/N08-PRIVATE-PATCH-OWNERSHIP.json']:bind(root/p)
bind(__file__)
out=pathlib.Path(tempfile.mkdtemp(prefix='resource-dependency-progress-',dir=base))
report=dict(identity='n08-resource-dependency-progress/1',status='NOT_ADOPTED_NO_ESTABLISHED_INPUT_BENEFIT_EXACT_SOURCE_RESTORED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),restoration=restoration,gates=gates,windows=windows,archivedSourceSubstitutions=substitutions,
 findings=[
  'Inspected rejected full render-port-fields and private patch-ownership trials before choosing a different local selector trial. This candidate compared only resource-relevant fields of proven private immutable drawable arrays, preserving field/key order, signed zero and sparse shape. Same catalog/project/session/generation required; generic/editor behavior unchanged. Existing one resident graph/strings only, comparison capped65536visits/depth32, full original computation on miss/error/capacity.',
  'Frozen-reference differential covers60stable private frames, path/hash/visibility/primitive/space/invalidLOD, completeanimation/constraints/morph/LOD,serializedkeyorder,last-value ordering,repeatserializationfailure/recovery,mutable/deepfrozen/accessor and depth40/66000visit fallback. Original native600warmup120ticks through actual MessageChannel retains121fullstate equalities,120warmnotifications plus43invalidation notifications,21controls,portclose/zeroresidency. Full resource computation count falls121to1; this is a work count,not net CPU or input performance proof.',
  'Actual private Game/Scene four snapshots preserve eight paired PNGs,picking,sameTicktransform/tint update,idle,resize,device-loss/restore,pending-input/fence behavior and zeroresources. Contentinstallcounts10/11/11/11 unchanged. Resource/camera/light mutation is covered by original native-port invalidation controls; no extra actual-file resource replacement window is claimed.',
  'Ordinary diagnostics-off120inputs:candidateP50/P9565.314/110.8603ms,adjacent exact-oldcontrol72.21115/103.5979ms,bothFAIL100ms. All originalpixel,orderedsequence,ledger,audio and13processretirement checks plus5negativecontrols pass. Candidate median is lower but tail higher; sequential runs do not establish causal regression or improvement. There is no established end-to-end benefit to justify retaining extra recursive comparisons.',
  'Archived candidate source and three new trial-only scripts, restored production selector byte-for-byte and removed only those new scripts. Candidate type/lint and restored typecheck pass. No production protocol/SDK,GLchecks,prechecks,composition,quality or budgets changed. Optional diagnostics remain off for future ordinary comparisons.',
  'Current native transfer repeatedly clones resource/binding subfields with equal values, but full-field compression previously added sending cost and this selector comparator also fails to establish latency benefit. Do not repeat these schemes without a stronger cost mechanism.'
 ],next='Stop repeating private field comparison and static resource/matrix microtrials. Investigate whether actual non-morph GPU output can be completely validated and reduced to exact bounds/error summaries on the GPU before the existing fence, reducing full3MiB readback rather than merely moving the unchanged CPU loop. This is an unproven feasibility question,not an authorized validation bypass: freeze a separate contract; test actual output bytes with all original per-vertex sentinel/finite checks,error order,signed-zero bounds,late corruption,GLstate/device/cancel and original budgets. Preserve binary64 morph thresholds via original full path unless exact equivalence is proven. Do not integrate or claim benefit from a shader/prototype alone; require ordinary functional and input evidence. If exact equivalence or bounded ownership fails, retain original full readback.',limitations=['N08-02 remainsIMPLEMENTING,all3acceptanceNOT_RUN;20/27DONE unchanged.','No-flicker baseline and listening/admin-terminal/device deferrals retained.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成私有资源依赖值比较复用试点并撤回：实际600预热/120发布，完整资源选择计算121降至1，所有121状态相等、21失效控制、端口/内存归零。原值/键顺序/错误、通用可变/访问器、深度与65536访问上限回退均与冻结源码一致。真实Game/Scene四帧8组PNG/拾取/同Tick变化/空闲/设备恢复/零资源通过。普通无额外诊断120输入候选P95 110.8603ms、紧邻旧代码对照103.5979ms均FAIL100ms；虽候选中位较低但尾部较高，不以计算次数下降宣称端到端收益。生产选择器逐字节恢复、候选和三项脚本留档，类型/lint通过；不重复私有字段比较与静态资源微优化。')
task['implementation']['remaining'][0]=report['next']+' 保留无闪烁与原暂缓边界；输入/整帧尚未通过。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
