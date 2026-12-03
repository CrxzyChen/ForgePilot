"""Register measured profile attachment while preserving all formal progress."""
import hashlib,json,shutil,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
path=Path(sys.argv[1]).resolve();audit=read(path);report=read(audit['report']);profile=read(ROOT/audit['profile']['path'])
assert audit['status']=='PASS_SCOPED_PROFILE_ADMISSION' and audit['legacyCasesPreserved']==12 and audit['newAttachmentControls']==9 and audit['originalAdapterControls']==25 and audit['independentCorruptionControls']==2
assert report['status']=='FAIL' and not report['changedInputs'] and len(report['tasks'])==3 and not profile['numericFailures']
for p,h in audit['hashes'].items():assert sha(p)==h,p
protected=['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/design/R16-MEASUREMENT-CONTRACT.json','docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json']
before={p:sha(ROOT/p) for p in protected};status_path=ROOT/'docs/testing/R16-ACCEPTANCE-V2-STATUS.json';workflow_path=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md';status=read(status_path);formal=status['formalProgress'].copy()
assert formal=={'accepted':33,'total':48,'R16':'3/6','R17':'0/6'} and 'currentMemoryProfileAdmission' not in status
for p in [status_path,workflow_path]:
 backup=path.parent/(p.name+'.before');assert not backup.exists();shutil.copyfile(p,backup)
receipt={'path':path.relative_to(ROOT).as_posix(),'sha256':sha(path)}
status['receipts']['currentMemoryProfileAdmission']=receipt
status['currentMemoryProfileAdmission']={**receipt,'status':audit['status'],'command':'python -X utf8 scripts/engine/check-r16-acceptance-v2.py --task all --current-memory-profile','contract':'docs/testing/R16-TIMELINE-PROFILE-ADMISSION-v1.json','profile':audit['profile'],'readinessReport':audit['report'],'readinessStatus':report['status'],'numericSummary':audit['summary'],'diagnosticAlerts':audit['diagnosticAlerts'],'bindings':len(audit['hashes']),'originalCasesPreserved':12,'newControls':9,'originalControls':25,'independentCorruptionControls':2,'inspectedReadinessBindings':report['inspectedUniqueFiles'],'taskResults':[{'task':r['task'],'status':r['status'],'historicalBindingChanges':len(r['bindingAudit']['changes']),'currentProfileStatus':r['currentProfileStatus']} for r in report['tasks']],'scope':profile['scope'],'qualification':'INCOMPLETE','formalAdmission':False,'productEditedThisStage':False,'remaining':profile['gaps']}
status['boundedTimeline']['subsequentNumericAdmission']=receipt
status['rawProfileEvaluator']['subsequentCurrentStudioSlice']=receipt
status['next'].insert(0,'Use --current-memory-profile on the v2 readiness adapter to attach the frozen current Studio mixed-lifecycle peak/close/growth fragment to P85-02-C4, P86-01-C4 and P86-02-C2. Legacy failures/drift and complete performance/capacity dimensions remain unchanged. Current mixed-DPI peak and nine final-DPI groups are executable numeric evidence; retain all nine growth alerts and finish the separately named gaps without repeating these measurements.')
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
heading='# 引擎框架开发方法\n\n';workflow=workflow_path.read_text(encoding='utf-8');assert workflow.startswith(heading)
paragraph=f"2026-10-12 当前内存子项接入v2入口：新增`python -X utf8 scripts/engine/check-r16-acceptance-v2.py --task all --current-memory-profile`，按冻结哈希读取当前三组全程采样并重算17401时间样本/117关闭/90增长值。整窗峰值明确为混合DPI，关闭含全部39轮、按最终DPI各13项，增长严格用各档最后预热边界作基准、每组10项；不混淆固定DPI整窗、不平均独立峰值。当前峰值最大1017.1015625MiB，硬数值无失败、9增长警报全部保留。新接入9控制及旧25控制通过；独立8247绑定、2原始数据破坏对照及12旧案例维度/失败原样保留复核见[接入审计](../{receipt['path']})。实际入口检查71534绑定、采集中变化0，旧P85-02/P86-01/P86-02分别FAIL/INCOMPLETE/FAIL，142/139/139历史绑定变化保持；部分当前profileRefs不提升完整性能或容量资格。原0/9缺入口失败基线保留，未启动新窗口或修改产品。趋势标定、观察开销等价、未观测资源/完整帧GPU及其他宿主仍是具体缺口，正式33/48、原预算和第二端点暂缓不变。\n\n"
workflow_path.write_text(heading+paragraph+workflow[len(heading):],encoding='utf-8')
assert before=={p:sha(ROOT/p) for p in protected} and read(status_path)['formalProgress']==formal
verification={'status':'PASS','record':receipt,'protected':before,'formalProgress':formal,'readinessStatus':report['status'],'updated':{str(p.relative_to(ROOT)):sha(p) for p in [status_path,workflow_path]}}
(path.parent/'registration.json').write_text(json.dumps(verification,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps({'status':'PASS','record':receipt,'formalProgress':formal,'readinessStatus':report['status']},ensure_ascii=False))
