"""Register current diagnostic attribution without changing acceptance budgets."""
import hashlib,json,shutil,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
path=Path(sys.argv[1]).resolve();audit=read(path)
assert audit['status']=='PASS_DIAGNOSTIC_EVIDENCE' and audit['cycles']==18 and audit['frames']==2160 and audit['capturedScripts']==63
for p,h in audit['hashes'].items():assert sha(p)==h,p
analysis=read(audit['analysis']);first,last=analysis['heapAndGc'][0],analysis['heapAndGc'][-1]
spaces=lambda row:{s['space_name']:s for s in row['spaces']}
a,b=spaces(first),spaces(last)
summary={'cycles':18,'frames':2160,'ticks':audit['ticks'],'audioStartStopPairs':576,'processObservations':37,'capturedScripts':63,'naturalGcEvents':audit['naturalGcEvents'],'cumulativeSampleBytes':analysis['profiles'][-1]['cumulativeSampleBytes'],'newSpaceCapacityFirstBytes':a['new_space']['space_size'],'newSpaceCapacityLastBytes':b['new_space']['space_size'],'oldSpaceUsedFirstBytes':a['old_space']['space_used_size'],'oldSpaceUsedLastBytes':b['old_space']['space_used_size'],'firstHeapCapacityBytes':first['heapTotal'],'lastHeapCapacityBytes':last['heapTotal']}
protected=['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/design/R16-MEASUREMENT-CONTRACT.json','docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json']
before={p:sha(ROOT/p) for p in protected}
status_path=ROOT/'docs/testing/R16-ACCEPTANCE-V2-STATUS.json';workflow_path=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md';status=read(status_path);formal=status['formalProgress'].copy()
assert formal=={'accepted':33,'total':48,'R16':'3/6','R17':'0/6'} and 'boundedMainAllocation' not in status
for p in [status_path,workflow_path]:
 backup=path.parent/(p.name+'.before');assert not backup.exists();shutil.copyfile(p,backup)
receipt={'path':path.relative_to(ROOT).as_posix(),'sha256':sha(path)}
scope='Current bounded full-workload diagnostic: primary observed main heap-capacity expansion is new_space; old_space used bytes decrease. Cumulative allocations and sampled V8 API/structuredClone callers are not retained sizes or causal explanation of ordinary-run/GPU RSS. Existing publication copying provides detached ownership; no product change is justified solely by cumulative allocated bytes.'
status['receipts']['boundedMainAllocation']=receipt
status['boundedMainAllocation']={**receipt,**summary,'bindings':len(audit['hashes']),'status':audit['status'],'scope':scope,'qualification':'NOT_RUN','formalAdmission':False,'productEditedThisStage':False,'next':'Reuse this current allocation/source attribution. Main new-space expansion must not be labelled an old-object leak. GPU private-commit growth, complete peak/resource coverage and independent calibrated trend qualification remain separate; do not repeat unchanged allocation profiles or change ownership semantics solely to lower allocation estimates.'}
status['boundedObserverRetention']['subsequentMainAllocation']=receipt
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
heading='# 引擎框架开发方法\n\n';workflow=workflow_path.read_text(encoding='utf-8');assert workflow.startswith(heading)
paragraph=f"2026-10-12 有界采集后主进程分配定位：复用当前完整应用及原40断言，18轮/2160帧/{audit['ticks']} tick/576声音对/37进程边界通过。现有采样方法取得63份真实引用脚本、131项自然GC，无未知采样节点；三段累计估计292508432/563108252/842493648字节。新生代空间容量13631488→56623104字节，老生代已用12195184→8742232字节，说明本次诊断所见主堆扩张主要在新生代，不可直接称为对象保留泄漏。明确的产品调用点包括运行状态发布structuredClone、UI回复与请求；累计分配不能替代保留量或证明删除独立副本安全，因此本轮不据此修改产品所有权语义。原新采集预检跨盘路径失败及独立审计换行失败保留；7273绑定复核见[当前分配审计](../{receipt['path']})。该18轮带分析器，不能替代39轮内存或GPU趋势资格；继续已有未完成峰值/资源覆盖、GPU提交量增长及独立标定工作，不重复无变化档案。正式33/48、原预算、第二物理端点暂缓保持。\n\n"
workflow_path.write_text(heading+paragraph+workflow[len(heading):],encoding='utf-8')
assert before=={p:sha(ROOT/p) for p in protected} and read(status_path)['formalProgress']==formal
registration={'status':'PASS','record':receipt,'summary':summary,'protected':before,'formalProgress':formal,'updated':{str(p.relative_to(ROOT)):sha(p) for p in [status_path,workflow_path]}}
(path.parent/'registration.json').write_text(json.dumps(registration,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'status':'PASS','record':receipt,'summary':summary,'formalProgress':formal},ensure_ascii=False))
