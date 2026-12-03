import copy, hashlib, json, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
receipt=(ROOT/sys.argv[1]).resolve();HERE=receipt.parent
read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
write=lambda p,v:p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
r=read(receipt);assert r['status']=='SCOPED_FULL_WORKBENCH_DIAGNOSTIC_JOURNEY_CHECKED'
protected={p:sha(ROOT/p) for p in ['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/design/R17-AUTHORING-CONTRACT-v1.json']}
sp=ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json';ap=ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json';wp=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
for p in [sp,ap,wp]:
 backup=HERE/(p.name+'.before');assert not backup.exists();backup.write_bytes(p.read_bytes())
s,a=read(sp),read(ap);old_s,old_a=copy.deepcopy(s),copy.deepcopy(a)
relative=receipt.relative_to(ROOT).as_posix();key='playerDiagnosticWorkbench'
changed={str((ROOT/p).resolve()):h for p,h in r['productChanges'].items()};affected=[]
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
  support['playerDiagnosticWorkbenchSourceApplicability']=dict(receipt=relative,changedBindings=mismatch,scope='Historical main/Workbench epochs remain preserved; current diagnostic journey does not reaccept unrelated full application, memory or performance evidence.')
  affected.append(name)
support=dict(receipt=relative,receiptSha256=sha(receipt),status='RECORDED',scope=r['scope'],caseSupport=['P88-02-C1'],currentWholeRecordedClosure=True,qualification='NOT_RUN',formalAdmission=False)
s['support'][key]=support;a['references'][key]={k:support[k] for k in ['receipt','receiptSha256','scope']}
fields=['baselineMissingNavigationCases','fullWorkbenchJourneys','realPlayerStarts','normalExitWitnesses','projectCloseOwnedRetirements','resourceEditorsOpened','runtimeUnchanged','reopenedSessionsEmpty','prepared','screenshots','preservedFailures','scope','limitations']
current=dict(path=relative,sha256=sha(receipt),contract='docs/design/R17-PLAYER-DIAGNOSTIC-WORKBENCH-v1.json',**{k:r[k] for k in fields},verifiedBindings=len(r['bindings']),corruptionControls=len(r['corruptionControls']),qualification='NOT_RUN',formalAdmission=False)
s['currentPlayerDiagnosticWorkbench']=current;a['latestPlayerDiagnosticWorkbench']=current
for root,field in [(s,'currentPlayerDiagnosticGui'),(a,'latestPlayerDiagnosticGui')]:root[field]['subsequentWorkbenchEvidence']=dict(receipt=relative,receiptSha256=sha(receipt),scope=r['scope'])
for c in s['cases']:
 if c['id']=='P88-02-C1':c['support'].append(key)
for c in a['cases']:
 if c['id']=='P88-02-C1':
  c['evidence'].append(key)
  c['reconciliation']+=' 后续playerDiagnosticWorkbench补充完整生产App/Workbench/main/preload/registry中的诊断旅程：运行菜单独立入口不启动Studio预览，两类项目实际启动/读取/打开资源编辑器/返回同会话/音频清单或无入口/正常关闭；各再启动一个Player后通过文件菜单关闭项目，核对所属进程和暂存目录消失，重新打开项目无旧会话。共4次真实Player启动、2次有回执且exit0的正常关闭、2次项目关闭清理；后者只认进程与暂存退场，不冒充额外优雅退出回执。开发UI2模式重开项目继续不启动AI；原缺菜单基线和脚本修正保留。该补充不是三个预设完整创作旅程、物理输入/DPI、GPU归因或性能验收，原案例不提升。'
remaining='完整Workbench中的独立Player诊断入口、读取、真实资源编辑器定位、返回同会话、音频清单/不可用、正常关闭和项目关闭清理/重开已通过两类真实项目流程。继续GPU上传/驻留和后端阶段、文件/字段/Tick完整归因、三个预设完整创作旅程、观察扰动、内存及性能资格。程序化DOM/CDP非物理输入，设备清单非物理切换/信号资格，关闭回执非保存或rollback。第二物理音频继续暂缓，原案例NOT_RUN。'
a['remainingWork']['system-resource-cost-attribution']=remaining
for root,field in [(s,'currentP8802CoverageAudit'),(a,'latestP8802CoverageAudit')]:
 if field in root:
  root[field]['subsequentPlayerDiagnosticWorkbenchEvidence']=dict(receipt=relative,receiptSha256=sha(receipt),scope=r['scope'])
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
entry='2026-10-12 R17完整Workbench诊断旅程：运行菜单新增Player诊断入口，直接打开现有运行文档，保持Studio预览停止且Tick不变。实际生产App/main/preload/registry在隔离应用和两个中性项目中完成读取、真实资源编辑器打开、返回同一诊断会话、音频清单/无入口、正常关闭；另各启动一次Player，经文件菜单关闭项目后所属进程和暂存目录退场，重开项目无旧会话。2个缺菜单基线保留；4次真实启动、2次回执与exit0正常关闭、2次项目退出清理。UI2开发验收模式重开项目继续不启动AI，正常产品路径行为不变。详见[完整工作台诊断记录](../'+relative+')。项目关闭的退场观察不冒充正常退出回执；DOM/CDP非物理输入，三个预设完整创作、GPU/后端与完整归因、扰动/内存/性能仍待完成。第二物理音频暂缓，未安装/发布/替换活动客户端，正式33/48不变。\n\n'
head,rest=wp.read_text(encoding='utf-8').split('\n\n',1);wp.write_text(head+'\n\n'+entry+rest,encoding='utf-8')
assert all(sha(ROOT/p)==h for p,h in protected.items())
write(HERE/'documentation-verification.json',dict(status='PASS',protected=protected,sourceEpochAnnotated=affected,originalCases=24,formalProgress=s['formalProgress'],formalAdmission=False,updated={p.relative_to(ROOT).as_posix():sha(p) for p in [sp,ap,wp]}))
print(json.dumps(dict(status='PASS',sourceEpochAnnotated=len(affected),originalCases=24,formalProgress=s['formalProgress'])))
