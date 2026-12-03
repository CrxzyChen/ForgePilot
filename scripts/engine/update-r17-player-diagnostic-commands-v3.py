import copy, hashlib, json, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];receipt=(ROOT/sys.argv[1]).resolve();HERE=receipt.parent
read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
write=lambda p,v:p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
r=read(receipt);assert r['status']=='SCOPED_RENDERER_HOST_AND_WORKBENCH_DELIVERY_IMPLEMENTED'
protected={p:sha(ROOT/p) for p in ['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/design/R17-AUTHORING-CONTRACT-v1.json']}
sp=ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json';ap=ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json';wp=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
for p in [sp,ap,wp]:
 backup=HERE/(p.name+'.before');assert not backup.exists();backup.write_bytes(p.read_bytes())
s,a=read(sp),read(ap);old_s,old_a=copy.deepcopy(s),copy.deepcopy(a)
relative=receipt.relative_to(ROOT).as_posix();key='playerDiagnosticCommandsV3'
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
  support['playerDiagnosticCommandsV3SourceApplicability']=dict(receipt=relative,changedBindings=mismatch,scope='Earlier host/UI/MCP closures with changed bindings remain historical. This receipt checks current renderer delivery and stated legacy regressions, not all prior lifecycle/failure/performance cases.')
  affected.append(name)
support=dict(receipt=relative,receiptSha256=sha(receipt),status='RECORDED',scope=r['scope'],caseSupport=['P88-02-C1'],currentWholeRecordedClosure=True,qualification='NOT_RUN',formalAdmission=False)
s['support'][key]=support;a['references'][key]={k:support[k] for k in ['receipt','receiptSha256','scope']}
fields=['baselineVersionFailures','humanSourceCases','packagedCases','ownedPlayerStarts','rendererReplies','gracefulStops','fullWorkbenchJourneys','workbenchPlayerStarts','workbenchNormalExitWitnesses','workbenchProjectCloseOwnedRetirements','controlledGuiCases','controlledProtocolCases','protocolNegativeControls','originalControlHostCases','originalV2CommandCases','dependencyGuardCases','scope','limitations']
current=dict(path=relative,sha256=sha(receipt),contract='docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v3.json',**{k:r[k] for k in fields},verifiedBindings=len(r['bindings']),corruptionControls=len(r['corruptionControls']),qualification='NOT_RUN',formalAdmission=False)
s['currentPlayerDiagnosticCommandsV3']=current;a['latestPlayerDiagnosticCommandsV3']=current
for root,fields_to_update in [(s,['currentPlayerRendererDiagnostics','currentPlayerDiagnosticWorkbench','currentPlayerDiagnosticGui']),(a,['latestPlayerRendererDiagnostics','latestPlayerDiagnosticWorkbench','latestPlayerDiagnosticGui'])]:
 for field in fields_to_update:
  if field in root:
   root[field]['subsequentRendererHostDelivery']=dict(receipt=relative,receiptSha256=sha(receipt),scope=r['scope'])
   if 'ordinaryHostDelivery' in root[field]:
    root[field]['ordinaryHostDeliveryAtOriginalReceipt']=root[field]['ordinaryHostDelivery']
    root[field]['ordinaryHostDelivery']='SCOPED_IMPLEMENTED_BY_SUBSEQUENT_RECEIPT'
for c in s['cases']:
 if c['id']=='P88-02-C1':c['support'].append(key)
for c in a['cases']:
 if c['id']=='P88-02-C1':
  c['evidence'].append(key)
  c['reconciliation']+=' 后续playerDiagnosticCommandsV3以session/3显式选择control/2，将按需Renderer资源快照交付到人类命令、源码/独立构建MCP和真实完整工作台；版本、owner、请求、严格有界结构及载荷合计受校验。手动读取只保留最新结果，项目或会话变化丢弃迟到回复；来源按钮打开真实资源文档，动态合计、来源未知、静态0不等于总成本0和未计量类别均明确。4个旧入口拒绝基线保留；4个源码/人类场景、2个构建MCP场景、2类完整工作台诊断旅程、11项受控GUI和5项协议检查通过，旧control/1及session/2回归通过。当前来源和产物闭包见新记录，不以历史通过冒充当前资格。仍不是完整三预设创作、GPU执行耗时、物理显存或完整文件/字段/上传Tick归因，原案例不提升。'
remaining='Renderer资源预算载荷已通过session/3交付普通宿主、人类/源码及独立构建MCP和现有真实工作台；当前源代码及Player二进制闭包已验证。下一步补GPU执行/上传阶段和后端耗时、动态资源完整归因、文件/字段/上传Tick关联、三个预设完整创作旅程、观察扰动、内存及性能资格。现有载荷不覆盖sprite实例缓冲、其他字形缓存、临时蒙皮、帧目标、管线、驱动开销和物理显存。第二物理音频继续暂缓，原案例NOT_RUN。'
a['remainingWork']['system-resource-cost-attribution']=remaining
for root,field in [(s,'currentP8802CoverageAudit'),(a,'latestP8802CoverageAudit')]:
 if field in root:
  root[field]['subsequentPlayerDiagnosticCommandsV3Evidence']=dict(receipt=relative,receiptSha256=sha(receipt),scope=r['scope'])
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
entry='2026-10-12 R17 Renderer诊断普通入口交付：session/3显式使用control/2，通过人类命令、源码和独立构建MCP以及真实完整Workbench按需读取Renderer预算载荷；严格检查版本/owner/请求/有界结构和合计。GUI手动读取、只保留最新结果、项目/会话变化丢弃迟到回复，资源按钮打开现有资源文档；静态部分、动态分组合计、来源未知和未计量类别可见。4个旧入口拒绝基线保留；源码/人类4场景、独立构建MCP2场景、完整工作台2场景、受控GUI11项、协议5项及旧版回归通过，详见[Renderer宿主与工作台记录](../'+relative+')。工作台含真实正常退出凭据和独立的项目关闭进程/临时目录退场检查；260px/150%仅为内容缩放布局检查。未安装或替换活动客户端。完整归因、三预设创作、GPU耗时/物理显存、扰动/内存/性能和第二物理音频资格仍未完成，正式33/48不变。\n\n'
head,rest=wp.read_text(encoding='utf-8').split('\n\n',1);wp.write_text(head+'\n\n'+entry+rest,encoding='utf-8')
assert all(sha(ROOT/p)==h for p,h in protected.items())
write(HERE/'documentation-verification.json',dict(status='PASS',protected=protected,sourceEpochAnnotated=affected,originalCases=24,formalProgress=s['formalProgress'],formalAdmission=False,updated={p.relative_to(ROOT).as_posix():sha(p) for p in [sp,ap,wp]}))
print(json.dumps(dict(status='PASS',sourceEpochAnnotated=len(affected),originalCases=24,formalProgress=s['formalProgress'])))
