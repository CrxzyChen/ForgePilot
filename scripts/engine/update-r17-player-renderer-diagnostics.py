import copy, hashlib, json, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];receipt=(ROOT/sys.argv[1]).resolve();HERE=receipt.parent
read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
write=lambda p,v:p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
r=read(receipt);assert r['status']=='SCOPED_NATIVE_RENDERER_RESOURCE_OBSERVATION_IMPLEMENTED'
protected={p:sha(ROOT/p) for p in ['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/design/R17-AUTHORING-CONTRACT-v1.json']}
sp=ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json';ap=ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json';wp=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
for p in [sp,ap,wp]:
 backup=HERE/(p.name+'.before');assert not backup.exists();backup.write_bytes(p.read_bytes())
s,a=read(sp),read(ap);old_s,old_a=copy.deepcopy(s),copy.deepcopy(a)
relative=receipt.relative_to(ROOT).as_posix();key='playerRendererDiagnostics'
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
  support['playerRendererDiagnosticsSourceApplicability']=dict(receipt=relative,changedBindings=mismatch,scope='Earlier Player source/binary closures remain historical. Current native renderer request and control/1 regression do not reaccept prior Studio/MCP/GUI, GPU timing, memory or performance closures.')
  affected.append(name)
support=dict(receipt=relative,receiptSha256=sha(receipt),status='RECORDED',scope=r['scope'],caseSupport=['P88-02-C1'],currentWholeRecordedClosure=True,qualification='NOT_RUN',formalAdmission=False)
s['support'][key]=support;a['references'][key]={k:support[k] for k in ['receipt','receiptSha256','scope']}
fields=['baselineVersionRejected','nativeJourneys','rendererSnapshots','v1RegressionJourneys','normalCloses','samples','tests','dependencyGuardCases','scope','limitations']
current=dict(path=relative,sha256=sha(receipt),contract='docs/design/R17-PLAYER-RENDERER-DIAGNOSTICS-v1.json',**{k:r[k] for k in fields},verifiedBindings=len(r['bindings']),corruptionControls=len(r['corruptionControls']),ordinaryHostDelivery='NOT_IMPLEMENTED',qualification='NOT_RUN',formalAdmission=False)
s['currentPlayerRendererDiagnostics']=current;a['latestPlayerRendererDiagnostics']=current
for root,field in [(s,'currentPlayerDiagnosticWorkbench'),(a,'latestPlayerDiagnosticWorkbench')]:root[field]['subsequentNativeRendererEvidence']=dict(receipt=relative,receiptSha256=sha(receipt),scope=r['scope'],ordinaryHostDelivery='NOT_IMPLEMENTED')
for c in s['cases']:
 if c['id']=='P88-02-C1':c['support'].append(key)
for c in a['cases']:
 if c['id']=='P88-02-C1':
  c['evidence'].append(key)
  c['reconciliation']+=' 后续playerRendererDiagnostics以native-player-control/2新增read-renderer-resources，在正常帧实际提交后按需读取真实Renderer预算载荷和静态加载计数；关联内容哈希/项目路径、观察Tick/源快照Tick/帧/设备代际，共享静态分配去重，动态载荷分组合计，未定位来源和截断明确。一次仅占一个窗口请求槽，超时取消但旧排队事件退场前不再入队；窗口线程无管道等待或回复序列化，无请求时不遍历资源。两个旧版拒绝基线保留，两类真实窗口各取两次快照并正常退出；旧control/1两类窗口回归通过。单位与依赖检查按记录核对。该接口尚未接入普通Studio/MCP/GUI；统计是现有预算覆盖的资源载荷，不是物理显存/GPU耗时/上传Tick，未计量类别明确，原案例不提升。'
remaining='原生Player control/2已按需读取帧提交后的资源预算载荷、静态加载计数和内容路径归因；先将新请求接入普通宿主、人类/MCP命令及现有诊断GUI，并验证当前Player二进制下真实工作台流程。随后补GPU执行/上传阶段和后端耗时、动态资源完整归因、文件/字段/上传Tick关联、三个预设完整创作旅程、观察扰动、内存及性能资格。现有数据不覆盖sprite实例缓冲、其他字形缓存、临时蒙皮、帧目标、管线、驱动开销和物理显存。第二物理音频继续暂缓，原案例NOT_RUN。'
a['remainingWork']['system-resource-cost-attribution']=remaining
for root,field in [(s,'currentP8802CoverageAudit'),(a,'latestP8802CoverageAudit')]:
 if field in root:
  root[field]['subsequentPlayerRendererDiagnosticsEvidence']=dict(receipt=relative,receiptSha256=sha(receipt),scope=r['scope'])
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
entry='2026-10-12 R17原生Renderer按需资源诊断：control/2新增read-renderer-resources，正常帧提交后才读取真实资源预算载荷、静态加载计数、内容路径/哈希、源Tick与设备代际；静态共享分配去重，动态载荷分组合计，来源缺失和截断显式。无请求不遍历资源；窗口不等待管道、回复序列化在控制线程；2秒超时取消，旧事件未退场时新请求明确忙碌，不积累队列。2个旧版本拒绝基线保留；2类真实Player各2次快照与正常退出、control/1两类真实回归，以及单位/依赖检查均见[Renderer诊断记录](../'+relative+')。现有资源预算统计不等于物理显存或GPU耗时，观察Tick不等于上传Tick，未计量类别列在协议中。普通Studio/MCP/GUI的新请求交付仍待接入；完整归因、创作、扰动/内存/性能和第二物理音频资格未完成，正式33/48不变。\n\n'
head,rest=wp.read_text(encoding='utf-8').split('\n\n',1);wp.write_text(head+'\n\n'+entry+rest,encoding='utf-8')
assert all(sha(ROOT/p)==h for p,h in protected.items())
write(HERE/'documentation-verification.json',dict(status='PASS',protected=protected,sourceEpochAnnotated=affected,originalCases=24,formalProgress=s['formalProgress'],formalAdmission=False,updated={p.relative_to(ROOT).as_posix():sha(p) for p in [sp,ap,wp]}))
print(json.dumps(dict(status='PASS',sourceEpochAnnotated=len(affected),originalCases=24,formalProgress=s['formalProgress'])))
