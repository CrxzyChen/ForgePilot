import copy, hashlib, json, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];receipt=(ROOT/sys.argv[1]).resolve();HERE=receipt.parent
read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
write=lambda p,v:p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
r=read(receipt);assert r['status']=='SCOPED_NATIVE_ON_DEMAND_GPU_TIMESTAMPS_IMPLEMENTED'
protected={p:sha(ROOT/p) for p in ['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/design/R17-AUTHORING-CONTRACT-v1.json']}
sp=ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json';ap=ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json';wp=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
for p in [sp,ap,wp]:
 backup=HERE/(p.name+'.before');assert not backup.exists();backup.write_bytes(p.read_bytes())
s,a=read(sp),read(ap);old_s,old_a=copy.deepcopy(s),copy.deepcopy(a)
relative=receipt.relative_to(ROOT).as_posix();key='playerGpuDiagnostics'
changed={str((ROOT/p).resolve()):h for p,h in {**r['productChanges'],**r['currentArtifacts']}.items()};affected=[]
for name,support in s['support'].items():
 if not isinstance(support,dict) or not isinstance(support.get('receipt'),str):continue
 prior=read(ROOT/support['receipt']);hashes={}
 for field in ['hashes','bindings','sources','copied','currentArtifacts','productChanges']:
  if isinstance(prior.get(field),dict):hashes.update(prior[field])
 mismatch=[]
 for p,h in hashes.items():
  absolute=str((ROOT/p).resolve())
  if absolute in changed and isinstance(h,str) and h!=changed[absolute]:mismatch.append(dict(path=Path(absolute).relative_to(ROOT).as_posix(),recorded=h,current=changed[absolute]))
 if mismatch:
  support['currentWholeRecordedClosure']=False
  support['playerGpuDiagnosticsSourceApplicability']=dict(receipt=relative,changedBindings=mismatch,scope='Earlier native and host/app closures with changed source or binary bindings remain historical. Current native control/3 and control/2/control/1 regressions do not reaccept earlier GUI/MCP or full performance evidence.')
  affected.append(name)
support=dict(receipt=relative,receiptSha256=sha(receipt),status='RECORDED',scope=r['scope'],caseSupport=['P88-02-C1'],currentWholeRecordedClosure=True,qualification='NOT_RUN',formalAdmission=False)
s['support'][key]=support;a['references'][key]={k:support[k] for k in ['receipt','receiptSha256','scope']}
fields=['baselineVersionRejected','nativeJourneys','gpuSnapshots','rendererSnapshots','v2RegressionJourneys','v1RegressionJourneys','normalCloses','gpuSamples','tests','dependencyGuardCases','scope','limitations']
current=dict(path=relative,sha256=sha(receipt),contract='docs/design/R17-PLAYER-GPU-DIAGNOSTICS-v1.json',**{k:r[k] for k in fields},verifiedBindings=len(r['bindings']),corruptionControls=len(r['corruptionControls']),ordinaryHostDelivery='NOT_IMPLEMENTED',qualification='NOT_RUN',formalAdmission=False)
s['currentPlayerGpuDiagnostics']=current;a['latestPlayerGpuDiagnostics']=current
for root,field in [(s,'currentPlayerDiagnosticCommandsV3'),(a,'latestPlayerDiagnosticCommandsV3')]:
 root[field]['subsequentNativeGpuEvidence']=dict(receipt=relative,receiptSha256=sha(receipt),scope=r['scope'],ordinaryGpuDelivery='NOT_IMPLEMENTED')
for c in s['cases']:
 if c['id']=='P88-02-C1':c['support'].append(key)
for c in a['cases']:
 if c['id']=='P88-02-C1':
  c['evidence'].append(key)
  c['reconciliation']+=' 后续playerGpuDiagnostics以native control/3加入read-renderer-gpu，按请求对下一个实际可绘制并提交呈现的主渲染pass写入一对GPU时间戳；同帧resolve/copy，异步映射由既有非阻塞设备轮询完成，不等待GPU或管道。单请求/2秒期限/无默认历史，取消和设备丢失不转移到新请求或代际。两类原版本拒绝基线保留；首次实现双重unmap导致的真实FAIL及单位失败保留，映射退休修正后重新验收。两类实际窗口各2次GPU快照与正常退出、旧control/2和control/1各两类回归，以及显式执行的真实GPU生命周期/原协议/原profile测试通过。原始整数时间戳、源Tick/帧/设备和时长可独立核算；主pass不包含上传、compute/shadow、排队、呈现/合成或物理扫描，不是完整按资源GPU归因。普通宿主/MCP/GUI的新GPU命令仍待交付；原案例资格不提升。'
remaining='运行中原生Player control/3已实现单次按需主渲染pass GPU时间戳与异步回读，当前两类窗口、旧版本和真实GPU生命周期通过。先将版本化GPU采样接入普通宿主、人类/MCP和既有诊断GUI；随后补上传/compute/shadow及后端阶段、完整动态资源归因、文件/字段/上传Tick关联、三个预设完整创作旅程、观察扰动、内存和性能资格。原control/2资源载荷仍不覆盖sprite实例缓冲、其他字形缓存、临时蒙皮、帧目标、管线/驱动开销与物理显存。第二物理音频继续暂缓，原案例NOT_RUN。'
a['remainingWork']['system-resource-cost-attribution']=remaining
for root,field in [(s,'currentP8802CoverageAudit'),(a,'latestP8802CoverageAudit')]:
 if field in root:
  root[field]['subsequentPlayerGpuDiagnosticsEvidence']=dict(receipt=relative,receiptSha256=sha(receipt),scope=r['scope'])
  for item in root[field]['requirements']:
   if item['id']=='system-resource-cost-attribution':item['state']='PARTIAL_IMPLEMENTATION';item['evidence'].append(key);item['limitation']=remaining
s['currentFailureLedger']['subsequentRegisteredEvidence'].append(dict(receipt=relative,receiptSha256=sha(receipt)))
s['next']=remaining+' 正式33/48及R16正式依赖保持不变。'
assert s['formalProgress']==old_s['formalProgress'] and s['formalDependencies']==old_s['formalDependencies']
for data,old in [(s,old_s),(a,old_a)]:
 assert len(data['cases'])==len(old['cases'])==24
 for c,b in zip(data['cases'],old['cases']):
  for field in ['id','scenario','expected','formalStatus','formalAdmission']:assert c[field]==b[field]
write(ap,a);s['currentOriginalCaseAssembly']['sha256']=sha(ap);write(sp,s)
entry='2026-10-12 R17运行中原生GPU按需采样：control/3新增read-renderer-gpu，下一可绘制正常帧主pass写入单对时间戳，同帧resolve/copy，异步映射由现有非阻塞设备轮询完成；窗口不等待GPU/管道，无默认采样历史。一次一个请求、2秒期限、取消/设备丢失显式；不支持时间戳明确拒绝，与原profile-frames排他，旧control/1和control/2保持。2个旧版本拒绝基线、首轮双重unmap真实失败和单位失败均保留；修正后2窗口各2次GPU读取并正常退出、2类旧control/2和control/1窗口回归、显式真实GPU生命周期与原定向测试通过，见[原生GPU采样记录](../'+relative+')。原始整数差值、观察帧/源Tick/设备代际绑定实际呈现提交；仅测主pass，排除上传、compute/shadow、排队、呈现/合成/物理扫描。普通宿主/MCP/GUI交付、完整归因/三预设创作/扰动/内存/性能仍待完成，第二物理音频暂缓，未安装/发布，正式33/48不变。\n\n'
head,rest=wp.read_text(encoding='utf-8').split('\n\n',1);wp.write_text(head+'\n\n'+entry+rest,encoding='utf-8')
assert all(sha(ROOT/p)==h for p,h in protected.items())
write(HERE/'documentation-verification.json',dict(status='PASS',protected=protected,sourceEpochAnnotated=affected,originalCases=24,formalProgress=s['formalProgress'],formalAdmission=False,updated={p.relative_to(ROOT).as_posix():sha(p) for p in [sp,ap,wp]}))
print(json.dumps(dict(status='PASS',sourceEpochAnnotated=len(affected),originalCases=24,formalProgress=s['formalProgress'])))
