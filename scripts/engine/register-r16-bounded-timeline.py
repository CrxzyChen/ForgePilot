"""Register completed current sampled windows; retain separate qualification gaps."""
import hashlib,json,shutil,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
path=Path(sys.argv[1]).resolve();audit=read(path)
assert audit['status']=='PASS_CURRENT_THREE_SAMPLED_WINDOWS' and audit['summary']['parents']==3 and audit['summary']['cycles']==117 and audit['summary']['frames']==14040
for p,h in audit['hashes'].items():assert sha(p)==h,p
protected=['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/design/R16-MEASUREMENT-CONTRACT.json','docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json']
before={p:sha(ROOT/p) for p in protected}
status_path=ROOT/'docs/testing/R16-ACCEPTANCE-V2-STATUS.json';workflow_path=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md';status=read(status_path);formal=status['formalProgress'].copy()
assert formal=={'accepted':33,'total':48,'R16':'3/6','R17':'0/6'} and 'boundedTimeline' not in status
for p in [status_path,workflow_path]:
 backup=path.parent/(p.name+'.before');assert not backup.exists();shutil.copyfile(p,backup)
receipt={'path':path.relative_to(ROOT).as_posix(),'sha256':sha(path)}
status['receipts']['boundedTimeline']=receipt
status['boundedTimeline']={**receipt,'status':audit['status'],**audit['summary'],'rows':audit['rows'],'bindings':len(audit['hashes']),'limits':audit['limits'],'productEditedThisStage':False,'qualification':'INCOMPLETE','formalAdmission':False,'remaining':['Independent calibrated retention trend and observer timing equivalence remain incomplete.','Unobserved resource counters, GPU association and other host/case dimensions remain separate.','Second physical endpoint remains DEFERRED_NOT_RUN.']}
status['boundedObserverRetention']['subsequentSampledWindowCoverage']=receipt
status['boundedMainAllocation']['subsequentSampledWindowCoverage']=receipt
status['next'].insert(0,'Current bounded Workbench now has three independent complete100ms sampled windows from pre-resume through all39 original mixed lifecycles and final retirement. Reuse the bound coverage evidence; do not rerun it unchanged. Trend calibration, observer timing equivalence, unobserved resource dimensions, GPU and other hosts remain separate qualification gaps.')
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
heading='# 引擎框架开发方法\n\n';workflow=workflow_path.read_text(encoding='utf-8');assert workflow.startswith(heading)
s=audit['summary'];peaks='/'.join(f"{r['sampledPeakMiB']:.4f}" for r in audit['rows'])
paragraph=f"2026-10-12 当前有界Workbench全程采样窗口补齐：在三个独立新父进程恢复首条指令前启动既有100ms进程树采样，每组固定9预热+30测量，原40断言及每轮120变化合成帧/32声音不变。总117轮/14040帧/3744声音对/237原边界，{s['completeTimelineSamples']}完整时间样本，无缺样/跳槽/迟到/过长/身份错误；三组采样峰值{peaks}MiB，均低于原1536MiB限值。退出前最后样本覆盖最终资源退休；与既有当前未采样39轮的18张三档DPI静态图RGBA一致。原始时间槽、进程PID+birth、当前RSS求和及全部工作量独立重算见[三组采样审计](../{receipt['path']})。有限100ms覆盖不等于连续瞬时峰值，静态语义配对也不等于计时观察器等价；内存趋势标定、未观测资源、GPU和其他宿主资格仍单列。复用本轮覆盖，不重复无变化长测；正式33/48、预算和第二物理音频暂缓不变。\n\n"
workflow_path.write_text(heading+paragraph+workflow[len(heading):],encoding='utf-8')
assert before=={p:sha(ROOT/p) for p in protected} and read(status_path)['formalProgress']==formal
verification={'status':'PASS','record':receipt,'summary':s,'protected':before,'formalProgress':formal,'updated':{str(p.relative_to(ROOT)):sha(p) for p in [status_path,workflow_path]}}
(path.parent/'registration.json').write_text(json.dumps(verification,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps({'status':'PASS','record':receipt,'summary':s,'formalProgress':formal},ensure_ascii=False))
