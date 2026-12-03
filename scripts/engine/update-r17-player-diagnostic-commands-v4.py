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
relative=receipt.relative_to(ROOT).as_posix();key='playerDiagnosticCommandsV4'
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
  support['playerDiagnosticCommandsV4SourceApplicability']=dict(receipt=relative,changedBindings=mismatch,scope='Earlier host/UI/MCP closures with changed bindings remain historical. Current GPU delivery checks and explicit older protocol/session regressions do not reaccept all prior lifecycle/failure/performance closures.')
  affected.append(name)
support=dict(receipt=relative,receiptSha256=sha(receipt),status='RECORDED',scope=r['scope'],caseSupport=['P88-02-C1'],currentWholeRecordedClosure=True,qualification='NOT_RUN',formalAdmission=False)
s['support'][key]=support;a['references'][key]={k:support[k] for k in ['receipt','receiptSha256','scope']}
fields=['baselineVersionFailures','humanSourceCases','packagedCases','ownedPlayerStarts','rendererReplies','gpuReplies','gracefulStops','fullWorkbenchJourneys','workbenchPlayerStarts','workbenchNormalExitWitnesses','workbenchProjectCloseOwnedRetirements','controlledGuiCases','controlledProtocolCases','protocolNegativeControls','originalControlHostCases','originalRendererHostCases','originalV3CommandCases','dependencyGuardCases','scope','limitations']
current=dict(path=relative,sha256=sha(receipt),contract='docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v4.json',**{k:r[k] for k in fields},verifiedBindings=len(r['bindings']),corruptionControls=len(r['corruptionControls']),qualification='NOT_RUN',formalAdmission=False)
s['currentPlayerDiagnosticCommandsV4']=current;a['latestPlayerDiagnosticCommandsV4']=current
for root,fields_to_update in [(s,['currentPlayerGpuDiagnostics','currentPlayerDiagnosticCommandsV3','currentPlayerDiagnosticWorkbench','currentPlayerDiagnosticGui']),(a,['latestPlayerGpuDiagnostics','latestPlayerDiagnosticCommandsV3','latestPlayerDiagnosticWorkbench','latestPlayerDiagnosticGui'])]:
 for field in fields_to_update:
  if field in root:
   root[field]['subsequentGpuHostDelivery']=dict(receipt=relative,receiptSha256=sha(receipt),scope=r['scope'])
   if field.endswith('PlayerGpuDiagnostics'):
    root[field]['ordinaryHostDeliveryAtOriginalReceipt']=root[field]['ordinaryHostDelivery']
    root[field]['ordinaryHostDelivery']='SCOPED_IMPLEMENTED_BY_SUBSEQUENT_RECEIPT'
for c in s['cases']:
 if c['id']=='P88-02-C1':c['support'].append(key)
for c in a['cases']:
 if c['id']=='P88-02-C1':
  c['evidence'].append(key)
  c['reconciliation']+=' 后续playerDiagnosticCommandsV4以session/4显式选择control/3，将单次主渲染pass GPU采样交付到人类命令、源码/独立构建MCP和实际完整工作台。严格校验uint64十进制字符串、先整数求差再浮点换算的时长一致性、呈现标志、源Tick/帧/设备、版本/owner/请求和16KiB数据界限；保留540672字节帧与1MiB普通返回预算。GUI手动读取、只留最新值，跨项目/会话迟到数据丢弃，明确错误且不自动重试，退出记录标明历史；原始整数在窄面板可读。4项版本拒绝基线和首轮遗漏共享命令导致的0/4失败均保留；当前人类/源码4、构建MCP2、真实工作台2场景、18受控GUI、5协议及原资源/控制客户端和session/3命令回归通过。主pass排除上传、compute/shadow、排队、呈现/合成/物理扫描，仍不是完整后端/按资源GPU归因或性能资格，原案例不提升。'
remaining='运行中主渲染pass GPU采样已通过session/4交付普通宿主、人类/源码及独立构建MCP和实际完整工作台，当前源代码及原生二进制绑定已核对；旧session/3及原控制/资源客户端回归通过。继续补上传/compute/shadow及后端阶段、完整动态资源归因、文件/字段/上传Tick关联、三个预设完整创作旅程、观察扰动、内存和性能资格。资源载荷仍不覆盖sprite实例缓冲、其他字形缓存、临时蒙皮、帧目标、管线/驱动开销与物理显存。第二物理音频继续暂缓，原案例NOT_RUN。'
a['remainingWork']['system-resource-cost-attribution']=remaining
for root,field in [(s,'currentP8802CoverageAudit'),(a,'latestP8802CoverageAudit')]:
 if field in root:
  root[field]['subsequentPlayerDiagnosticCommandsV4Evidence']=dict(receipt=relative,receiptSha256=sha(receipt),scope=r['scope'])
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
entry='2026-10-12 R17 GPU诊断普通入口交付：session/4显式选择control/3，player.diagnostics.gpu在共享人类注册表、源码/独立构建MCP与真实完整Workbench读取单次主渲染pass。uint64十进制原始值先整数求差再换算，与回包时长严格一致；校验版本/owner/请求/源Tick/帧/设备/呈现标志，16KiB数据、540672字节管道帧和1MiB普通返回边界保持。GUI手动读取且只留最新结果，跨项目/会话丢弃迟到回复，错误不自动重试，退出记录标明历史；260px/150%内容缩放原始整数可读。4版本拒绝基线、首次遗漏注册表0/4和lint目标语法失败均保留。当前人类/源码4、独立构建MCP2、完整工作台2场景、18受控GUI、5新协议/28畸形数据及旧资源/控制客户端和session/3命令回归通过，见[GPU宿主与工作台记录](../'+relative+')。主pass排除上传、compute/shadow、排队、呈现/合成/物理扫描；完整归因/三预设创作/扰动/内存/性能未资格化，第二物理音频暂缓，未安装或替换活动客户端，正式33/48不变。\n\n'
head,rest=wp.read_text(encoding='utf-8').split('\n\n',1);wp.write_text(head+'\n\n'+entry+rest,encoding='utf-8')
assert all(sha(ROOT/p)==h for p,h in protected.items())
write(HERE/'documentation-verification.json',dict(status='PASS',protected=protected,sourceEpochAnnotated=affected,originalCases=24,formalProgress=s['formalProgress'],formalAdmission=False,updated={p.relative_to(ROOT).as_posix():sha(p) for p in [sp,ap,wp]}))
print(json.dumps(dict(status='PASS',sourceEpochAnnotated=len(affected),originalCases=24,formalProgress=s['formalProgress'])))
