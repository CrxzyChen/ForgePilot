import copy, hashlib, json, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];receipt=(ROOT/sys.argv[1]).resolve();HERE=receipt.parent
read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
write=lambda p,v:p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
r=read(receipt);assert r['status']=='SCOPED_GPU_HOST_AND_WORKBENCH_DELIVERY_IMPLEMENTED'
protected={p:sha(ROOT/p) for p in ['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/design/R17-AUTHORING-CONTRACT-v1.json']}
sp=ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json';ap=ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json';wp=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
for p in [sp,ap,wp]:
 backup=HERE/(p.name+'.before');assert not backup.exists();backup.write_bytes(p.read_bytes())
s,a=read(sp),read(ap);old_s,old_a=copy.deepcopy(s),copy.deepcopy(a)
relative=receipt.relative_to(ROOT).as_posix();key='playerDiagnosticCommandsV5'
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
  support['playerDiagnosticCommandsV5SourceApplicability']=dict(receipt=relative,changedBindings=mismatch,scope='Earlier host/UI/MCP closures with changed bindings remain historical. Current GPU delivery checks and explicit older protocol/session regressions do not reaccept all prior lifecycle/failure/performance closures.')
  affected.append(name)
support=dict(receipt=relative,receiptSha256=sha(receipt),status='RECORDED',scope=r['scope'],caseSupport=['P88-02-C1'],currentWholeRecordedClosure=True,qualification='NOT_RUN',formalAdmission=False)
s['support'][key]=support;a['references'][key]={k:support[k] for k in ['receipt','receiptSha256','scope']}
fields=['baselineVersionFailures','humanSourceCases','packagedCases','ownedPlayerStarts','rendererReplies','gpuReplies','gracefulStops','fullWorkbenchJourneys','workbenchPlayerStarts','workbenchNormalExitWitnesses','workbenchProjectCloseOwnedRetirements','controlledGuiCases','controlledProtocolCases','protocolNegativeControls','originalControlHostCases','originalRendererHostCases','originalV4CommandCases','dependencyGuardCases','scope','limitations']
current=dict(path=relative,sha256=sha(receipt),contract='docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v5.json',**{k:r[k] for k in fields},verifiedBindings=len(r['bindings']),corruptionControls=len(r['corruptionControls']),qualification='NOT_RUN',formalAdmission=False)
s['currentPlayerDiagnosticCommandsV5']=current;a['latestPlayerDiagnosticCommandsV5']=current
for root,fields_to_update in [(s,['currentPlayerGpuShadowDiagnostics','currentPlayerDiagnosticCommandsV4','currentPlayerDiagnosticWorkbench','currentPlayerDiagnosticGui']),(a,['latestPlayerGpuShadowDiagnostics','latestPlayerDiagnosticCommandsV4','latestPlayerDiagnosticWorkbench','latestPlayerDiagnosticGui'])]:
 for field in fields_to_update:
  if field in root:
   root[field]['subsequentGpuHostDelivery']=dict(receipt=relative,receiptSha256=sha(receipt),scope=r['scope'])
   if field.endswith('PlayerGpuShadowDiagnostics'):
    root[field]['ordinaryHostDeliveryAtOriginalReceipt']=root[field]['ordinaryHostDelivery']
    root[field]['ordinaryHostDelivery']='SCOPED_IMPLEMENTED_BY_SUBSEQUENT_RECEIPT'
for c in s['cases']:
 if c['id']=='P88-02-C1':c['support'].append(key)
for c in a['cases']:
 if c['id']=='P88-02-C1':
  c['evidence'].append(key)
  c['reconciliation']+=' 后续playerDiagnosticCommandsV5以session/5显式选择control/4，将主渲染与可选阴影pass GPU采样交付人类命令、源码/独立构建MCP和实际完整工作台。阴影未执行时必须为NOT_EXECUTED及null；测量时严格校验uint64整数差、时长及同帧阴影先于主pass。旧session/4和GPU v1保持。4项版本拒绝基线保留；新版人类/源码4、构建MCP2、完整工作台2场景、20受控GUI、6协议/47畸形数据、原控制/资源客户端及旧session/4四项命令回归通过。生产Studio依赖图类型检查通过，全库类型检查的四个未修改测试文件仍有7项错误。上传、compute、排队、呈现/合成/物理扫描及完整性能未覆盖，原案例不提升。'
remaining='主渲染与可选阴影pass的GPU计时已通过session/5交付普通宿主、人类/源码及独立构建MCP和完整工作台；阴影未执行明确为null，原session/4保持兼容。继续完成GPU上传/compute及其他后端阶段、动态资源文件/字段/上传Tick归因、观察扰动、内存和性能资格；逐域Inspector人工编辑与真实AI对话仍未由三预设自动化覆盖。全库类型检查仍有7项未修改测试脚本错误，本次完整Studio生产依赖图检查通过。第二物理音频暂缓，原案例正式状态不变。'
a['remainingWork']['system-resource-cost-attribution']=remaining
for root,field in [(s,'currentP8802CoverageAudit'),(a,'latestP8802CoverageAudit')]:
 if field in root:
  root[field]['subsequentPlayerDiagnosticCommandsV5Evidence']=dict(receipt=relative,receiptSha256=sha(receipt),scope=r['scope'])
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
entry='2026-10-12 R17阴影GPU诊断普通入口交付：session/5显式选择control/4，严格准入observation/2，主渲染和可选阴影分别显示，未执行阴影为NOT_EXECUTED/null。新旧版保持明确边界，整数时间戳、源Tick/帧/设备、请求owner及16KiB/540672字节/1MiB返回预算校验保持；GUI手动读取，迟到回复丢弃、错误不自动重试。4个新版入口拒绝基线保留；人类/源码4、独立构建MCP2、完整工作台2、20受控GUI、6新协议/47畸形数据、原控制/资源及session/4回归通过。132次命令、88条MCP回包、10600绑定和6数据破坏对照见[阴影GPU宿主交付记录](../'+relative+')。实际工作台关闭、项目退出后的所属进程/临时目录退休和重开无旧会话均验证，260px/150%下原始整数可读。完整Studio生产类型及lint通过；全库TypeScript仍在4个未修改测试文件中报7错，失败单列保留。上传/compute/呈现合成/物理扫描和完整性能仍未资格化，第二物理音频暂缓，正式33/48不变。\n\n'
head,rest=wp.read_text(encoding='utf-8').split('\n\n',1);wp.write_text(head+'\n\n'+entry+rest,encoding='utf-8')
assert all(sha(ROOT/p)==h for p,h in protected.items())
write(HERE/'documentation-verification.json',dict(status='PASS',protected=protected,sourceEpochAnnotated=affected,originalCases=24,formalProgress=s['formalProgress'],formalAdmission=False,updated={p.relative_to(ROOT).as_posix():sha(p) for p in [sp,ap,wp]}))
print(json.dumps(dict(status='PASS',sourceEpochAnnotated=len(affected),originalCases=24,formalProgress=s['formalProgress'])))
