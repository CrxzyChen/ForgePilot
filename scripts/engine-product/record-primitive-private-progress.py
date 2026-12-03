"""Bind the rejected private primitive preparation trial and exact restoration."""
import datetime,hashlib,json,pathlib,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={};archives={};substitutions=[]
def bind(p):
 p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
for folder in ['primitive-private-before-75lzspup','primitive-private-candidate-64gly2ti']:
 for p in (base/folder).rglob('*'):
  if p.is_file():archives[sha(p)]=bind(p)
def verify(mapping):
 for p,h in mapping.items():
  if pathlib.Path(p).is_file()and sha(p)==h:bind(p)
  else:
   assert h in archives,(p,h)
   a=bind(archives[h]);r=dict(source=p,sha256=h,snapshot=str(a))
   if r not in substitutions:substitutions.append(r)
contract=bind(root/'docs/development/contracts/N08-PRIMITIVE-PRIVATE-PREPARATION.json');spec=read(contract)
previous=bind(root/spec['basis']);priorRejected=bind(root/spec['priorRejected'])
restorationPath=bind(base/'primitive-private-candidate-64gly2ti/restoration.json');restoration=read(restorationPath)
for r in restoration['restored']:assert sha(bind(r['path']))==sha(bind(r['snapshot']))==r['sha256']
for r in restoration['archived']:assert sha(bind(r['snapshot']))==r['sha256']
for p in restoration['removedOwnNewFiles']:assert not (root/p).exists()
entries=[('original-gpu','R15/studio-instancing-gpu/run-8iFsrD',1),('private-gpu','N08/primitive-private-gpu/run-enNlC6',1),('private-budget-pressure','N08/primitive-private-gpu/run-KdMYPj',1),('private-window','N08/primitive-private-window/run-bCoHeV',2),('candidate-input','N08/input-tail-trace/run-TUywN0',1),('control-input','N08/input-tail-trace/run-owpwr4',1)]
gates=[]
for label,folder,count in entries:
 p=bind(root/'artifacts/engine-functional'/folder/'result.json');g=read(p);assert g['status']=='PASS'and len(g['cases'])==count and all(c['status']=='PASS'for c in g['cases'])and not g['failures']and not g['skips']and not g['changedInputs'];verify(g['hashes']);verify(g.get('artifactHashes',{}));gates.append(dict(label=label,path=str(p),scope=g['scope'],cases=g['cases']))
p=bind(root/'artifacts/r10-architecture/P68-01/run-lNJQj5/result.json');g=read(p);assert g['status']=='PASS'and len(g['cases'])==4 and not g['failures']and not g['skips']and not g['changedInputs'];verify(g['hashes']);verify(g.get('artifactHashes',{}));gates.append(dict(label='module-dependencies',path=str(p),cases=g['cases']))
for index in [0,1,2]:
 d=gates[index]['cases'][0]['details'];assert len(d['branches'])==14 and len(d['allocationFailures'])==2 and d['ownedAfterTeardown']==0
d=gates[2]['cases'][0]['details'];assert len(d['privateCases'])==10 and d['privateWork']['privateBatchReuses']>=5 and d['privateWork']['residentCpuBytesEstimate']==d['privateWork']['residentGpuBytes']==0
w=gates[3]['cases'][0]['details'];assert w['privateBatchReuses']==[0,0,1,3]and w['avoidedRecordLanes']==[0,0,10220,21080]and w['actualPngEqual']and w['sameTickPixelChange']and w['sceneRegionsEqual']and w['ownedAfterClose']==0
windows=[]
for label,folder in [('candidate','input-capture-page-prepared-QCZ2ww/capture-eogSHj'),('control','input-capture-page-prepared-rPmQ2z/capture-F4bpt5')]:
 folder=base/folder;raw=read(bind(folder/'result.json'));assert raw['retirement']==dict(checked=13,alive=[])and raw['exit']==dict(code=0,signal=None)and raw['webglContext']['desynchronized']is False and raw['webglContext']['preserveDrawingBuffer']is True
 parts={}
 for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']:
  a=read(bind(folder/(name+'.json')));verify(a['hashes']);parts[name]={k:v for k,v in a.items()if k!='hashes'}
 latency=parts['input-latency-analysis'];assert latency['budget']=='FAIL'and latency['upperBoundMs']['samples']==120 and len(latency['negativeControls'])==5 and latency['causal']['work']['installed']==latency['causal']['work']['uninstalled']==0
 assert len(parts['input-tail-stage-analysis']['negativeControls'])==3 and len(parts['input-gpu-timing-analysis']['negativeControls'])==10
 gpu=parts['input-gpu-timing-analysis']['animation'];assert gpu['queries']['created']==gpu['queries']['deleted']==gpu['measured']and gpu['queries']['live']==0 and not gpu['pending']
 windows.append(dict(label=label,raw=str(folder/'result.json'),analyses=parts))
assert abs(windows[0]['analyses']['input-latency-analysis']['upperBoundMs']['p95']-108.9559)<.001
assert abs(windows[1]['analyses']['input-latency-analysis']['upperBoundMs']['p95']-104.6643)<.001
assert windows[0]['analyses']['input-gpu-timing-analysis']['animation']['measured']==171 and not windows[0]['analyses']['input-gpu-timing-analysis']['animation']['measuredWithoutCompletedFence']
assert windows[1]['analyses']['input-gpu-timing-analysis']['animation']['measured']==165 and windows[1]['analyses']['input-gpu-timing-analysis']['animation']['measuredWithoutCompletedFence']==[165]
c=read(bind(base/'primitive-private-control-W5TPZ0/result.json'))
for r in c['sources']:assert sha(bind(r['candidate']))==r['candidateSha256']
for p in (base/'primitive-private-control-W5TPZ0').iterdir():
 if p.is_file():bind(p)
for p in base.glob('primitive-private-*.log'):
 if not p.name.endswith('-record.log'):bind(p)
bind(__file__)
out=pathlib.Path(tempfile.mkdtemp(prefix='primitive-private-progress-',dir=base))
report=dict(identity='n08-primitive-private-progress/1',status='NOT_ADOPTED_NO_ORDINARY_INPUT_BENEFIT_EXACT_BASELINE_RESTORED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),priorRejected=str(priorRejected),contract=str(contract),restoration=restoration,gates=gates,ordinaryWindows=windows,archivedSourceSubstitutions=substitutions,
 findings=[
  'Implemented ordinary main primitive batch preparation reuse, beyond prior unchanged-buffer trial: receiver-private immutable drawable identity plus existing numeric-cache-owned read-only matrix identity proves exact ordered records already validated. Warm path still resolves current matrices and checks GPUallowance; skipswholeFloat32record/IDconstruction,fullfinitecheck,per-lanecomparison,copiedrecords andGLbinding queries. Generic/mutable/changed inputs retain originalprepare. No regrouping/culling/order/shadow/GLerror orfencechange.',
  'Proofs are weakdrawable/matrix references attached to existing poolrow, charged192bytes/item against unchangedcombined16MiB/64row limits. Extra proof capacity failure fallsback to originalpath,never increasescapacity. Context/generation/absence/clear/dispose invalidate withrow. No retainedauthoritativeDTOor newpublicprotocol.',
  'OriginalactualGPU14branches+2allocationfailures pass unchanged. Added10controls:privatewarmpixels/noquery/bind,avoided160lanes,tightenedallowance/NaN,replacedprivate tint/readmission,matrixownerclear,order,signedzero,firstnumericfailure,mutablefallback,absence/clear/dispose/rebuild,plusnear16MiB proof-overheadfallback (last control appended separately; case list10). FinalGPUowned0. Initial9-control script preserved when addingpressure test.',
  'Actualprivate Game/Scene before/candidate4snapshots including sameTicktransform/tint mutation:allPNG/picking/idle/resize/device/pendinginput/fence/lifecycle checks preserved;owned0. Mainbatchreuses0/0/1/3 andavoidedrecordlanes0/0/10220/21080 proveordinarypath exercised. This is work reduction,not inputqualification.',
  'Ordinary120inputs:candidateP50/P95=80.05925/108.9559ms,adjacentexactoldcontrol74.3389/104.6643ms,bothFAIL100ms. Candidateframe-to-drawmedian13.95 vs21.35ms butinput-to-store31.35 vs23.45ms;overallbenefitnotestablished. Sequentialruns cannotprovecausalregression;do not addquantiles orcherry-picklowerstage.171candidateGPUqueries fullymeasured/paired/deleted;165controlmeasured/deleted withterminalquery165lackingcompletedhostfence. Originalpixels/sequence/ledger/audio/13processretirementpass,subscriptioninstallation0inboth.',
  'Archived completecandidate,checks andexactfrozenreference;restoredproductionpool/rendererbyte-for-byteandremovedonlynewcandidatechecks. No sourceprovenanceorvalidationrelaxation adopted. Candidate type/lint and4dependencychecks pass;restoredtypecheck passes. Normalcomposition/READ/2prechecks/quality/workload/budgets unchanged.'
 ],next='Keep restored baseline. Do not repeat post-group primitive-record/unchanged-buffer micro-optimizations. Inspect upstream recurring opaque ordering/visibility/group formation and shadow/main preparation for reusable whole static draw-plan data, using actual stable private identities and camera/resource version invalidation. Preserve existing frame/matrix/frustum failed candidates and generic/mutable semantics; require larger actual avoidedwork before another ordinaryinput comparison. Stable100msinput/fullframe16.7ms qualification remains required.',limitations=['N08-02 IMPLEMENTING/all3acceptanceNOT_RUN;20/27DONE unchanged.','User no-flicker observation,normalcomposition,N06listening/N08-01actualadministrator terminal anddevice deferrals retained.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02');assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])and not any('primitive-private-progress-'in e for e in task['evidence'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成普通主绘制私有实例整批准备复用试点并撤回：相同接收端私有不可变drawable和数值缓存只读matrix身份，省去整批记录/ID构造及重复有限性/逐lane比较/复制/绑定；GPU预算仍每次检查，弱凭据192B/项计入原16MiB/64行，超容量走原路径。原真实GPU14类行为/2分配失败及10私有控制通过，含变化tint/矩阵身份/顺序/负零、可变数据、首次数值错误、预算收紧、临界16MiB回退和释放。真实Game/Scene四帧对应图像/拾取/同Tick更新/空闲/设备/零资源通过，普通路径复用计数0/0/1/3，跳过记录字段0/0/10220/21080。普通120输入候选P95 108.9559ms，对照104.6643ms，均FAIL100ms，整体收益不成立；两轮像素/序列/音频/ledger/13进程退出通过。候选171查询全配对删除，对照165末查询缺完成hostfence但均无存活。生产两文件逐字节恢复、候选与检查完整留档，类型/模块检查通过；不再重复批次形成之后的记录微优化，下一步检查更上游静态可见性/顺序/批次准备复用。')
task['implementation']['remaining'][0]=report['next']+' 保留无闪烁、完整校验/预算及原试听/管理员终端暂缓；三项验收NOT_RUN。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
