import copy, hashlib, json, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
receipt=(ROOT/sys.argv[1]).resolve();r=read(receipt);assert r['status']=='SCOPED_PRODUCT_VERSION_FIXED'
protected={p:sha(ROOT/p) for p in ['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/design/R17-AUTHORING-CONTRACT-v1.json']}
sp=ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json';ap=ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json';wp=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
for p in [sp,ap,wp]:
 backup=receipt.parent/(p.name+'.before');assert not backup.exists();backup.write_bytes(p.read_bytes())
s,a=read(sp),read(ap);old_s,old_a=copy.deepcopy(s),copy.deepcopy(a)
relative=receipt.relative_to(ROOT).as_posix();key='productVersion'
changed={str((ROOT/p).resolve()):h for p,h in r['productChanges'].items()};affected=[]
for name,prior in s['support'].items():
 if not isinstance(prior,dict) or not prior.get('receipt'):continue
 record=read(ROOT/prior['receipt']);mismatch=[]
 for field in ['hashes','bindings','sources','copied','currentArtifacts','productChanges']:
  values=record.get(field)
  if not isinstance(values,dict):continue
  for p,h in values.items():
   absolute=str((ROOT/p).resolve())
   if absolute in changed and isinstance(h,str) and h!=changed[absolute]:mismatch.append(dict(path=p,recorded=h,current=changed[absolute]))
 if mismatch:
  prior['currentWholeRecordedClosure']=False
  prior['productVersionSourceApplicability']=dict(receipt=relative,changedBindings=mismatch,scope='Only main product-version import and three metadata sources changed. Historical whole closures remain historical; targeted create/build/AppInfo evidence does not reaccept GUI authoring, runtime or performance suites.')
  affected.append(name)
support=dict(receipt=relative,receiptSha256=sha(receipt),status='RECORDED',scope=r['scope'],caseSupport=['P88-02-C1'],currentWholeRecordedClosure=True,qualification='NOT_RUN',formalAdmission=False)
s['support'][key]=support;a['references'][key]={k:support[k] for k in ['receipt','receiptSha256','scope']}
fields=['productVersion','launchModes','versionAssertions','createdProjects','developmentBuilds','baselineVersionMismatches','dependencyGuardCases','scope','limitations']
current=dict(path=relative,sha256=sha(receipt),contract=r['contract'],**{k:r[k] for k in fields},verifiedBindings=len(r['bindings']),corruptionControls=len(r['corruptionControls']),qualification='NOT_RUN',formalAdmission=False)
s['currentProductVersion']=current;a['latestProductVersion']=current
for c in s['cases']:
 if c['id']=='P88-02-C1':c['support'].append(key)
for c in a['cases']:
 if c['id']=='P88-02-C1':
  c['evidence'].append(key)
  c['reconciliation']+=' 后续productVersion修正实际开发文件入口将Electron版本误作引擎版本的问题：main构建时绑定产品package版本，AppInfo、新项目manifest与构建报告共三处使用产品版本，Electron运行时版本仍单独返回。真实完整应用的文件/目录两种入口分别创建三种预设并构建，14个字段断言、6个项目与6次构建通过；目录入口不是已安装版本验收，系统目录选择器采用仅返回测试自有路径的适配器，无AI会话。SDK缺失环境失败与7字段错误的版本基线保留；原72操作旅程和历史报告不改写，原案例状态不提升。'
for root,field in [(s,'currentWorkbenchAuthoringJourney'),(a,'latestWorkbenchAuthoringJourney')]:
 follow=root[field]['buildMetadataFollowUp']
 assert follow['status']=='OPEN'
 follow['statusAtOriginalReceipt']='OPEN'
 follow['status']='RESOLVED_BY_SUBSEQUENT_EVIDENCE'
 follow['resolution']=dict(receipt=relative,receiptSha256=sha(receipt),scope=r['scope'])
assert 'development-build-product-version' in a['remainingWork']
del a['remainingWork']['development-build-product-version']
s['currentFailureLedger']['subsequentRegisteredEvidence'].append(dict(receipt=relative,receiptSha256=sha(receipt)))
s['next']='开发文件入口的产品版本字段已修正并通过两种真实应用入口的14项断言。继续完成GPU上传/compute/shadow及后端阶段、完整动态资源归因和文件/字段/上传Tick关联、观察扰动、内存及性能资格；逐域Inspector人工编辑与真实AI对话未由三预设自动化覆盖。第二物理音频继续暂缓，R16正式依赖及正式33/48不变。'
assert s['formalProgress']==old_s['formalProgress'] and s['formalDependencies']==old_s['formalDependencies']
for data,old in [(s,old_s),(a,old_a)]:
 assert len(data['cases'])==len(old['cases'])==24
 for c,b in zip(data['cases'],old['cases']):
  for field in ['id','scenario','expected','formalStatus','formalAdmission']:assert c[field]==b[field]
write(ap,a);s['currentOriginalCaseAssembly']['sha256']=sha(ap);write(sp,s)
entry='2026-10-12 R17产品版本元数据修复：普通开发文件入口的app.getVersion()返回Electron 44.1.1，导致AppInfo、新项目engine.version、构建engineVersion误写。main现以构建时绑定的package产品版本0.4.0-preview.1提供三处元数据，Electron版本仍独立返回。文件/目录入口真实完整应用各创建2D/3D/混合预设并构建，14版本断言、6项目/6构建通过；类型/lint和实际依赖守卫4项通过。目录启动不冒充安装验收，目录选择器仅测试自有路径，无AI会话；保留SDK缺失环境失败和7字段错误基线，不改写历史项目/报告。见[产品版本修复记录](../'+relative+')。其余归因、内存、观察扰动与性能资格仍待完成，第二物理音频暂缓，正式33/48不变。\n\n'
head,rest=wp.read_text(encoding='utf-8').split('\n\n',1);wp.write_text(head+'\n\n'+entry+rest,encoding='utf-8')
assert all(sha(ROOT/p)==h for p,h in protected.items())
write(receipt.parent/'documentation-verification.json',dict(status='PASS',protected=protected,originalCases=24,formalProgress=s['formalProgress'],sourceEpochAnnotated=affected,updated={p.relative_to(ROOT).as_posix():sha(p) for p in [sp,ap,wp]}))
print(json.dumps(dict(status='PASS',originalCases=24,formalProgress=s['formalProgress'],sourceEpochAnnotated=len(affected))))
