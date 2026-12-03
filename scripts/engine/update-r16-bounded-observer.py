"""Register the verified collector correction, preserving formal admission."""
import hashlib,json,shutil,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
path=Path(sys.argv[1]).resolve();record=read(path)
assert record['status']=='BOUNDED_OBSERVER_AND_CURRENT_MIXED_WORK_VERIFIED' and record['qualification']=='INCOMPLETE' and record['formalAdmission'] is False
assert record['summary']['cycles']==39 and record['summary']['frames']==4680
for p,h in record['hashes'].items():assert sha(p)==h,p
protected=['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/design/R16-MEASUREMENT-CONTRACT.json','docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json']
before={p:sha(ROOT/p) for p in protected}
status_path=ROOT/'docs/testing/R16-ACCEPTANCE-V2-STATUS.json';workflow_path=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
status=read(status_path);formal=status['formalProgress'].copy();assert formal=={'accepted':33,'total':48,'R16':'3/6','R17':'0/6'}
assert 'boundedObserverRetention' not in status
for p in [status_path,workflow_path]:
 backup=path.parent/(p.name+'.before');assert not backup.exists();shutil.copyfile(p,backup)
receipt={'path':path.relative_to(ROOT).as_posix(),'sha256':sha(path)}
status['receipts']['boundedObserverRetention']=receipt
status['boundedObserverRetention']={**receipt,'status':record['status'],**record['summary'],'bindings':len(record['hashes']),'scope':record['scope'],'adoptedRunner':'scripts/engine/check-r16-bounded-observer-workbench.mjs','method':'docs/testing/R16-BOUNDED-OBSERVER-WORKBENCH-v1.json','qualification':'INCOMPLETE','formalAdmission':False,'productEditedThisStage':False,'remaining':['No calibrated same-DPI trend tolerance or independent repeatability qualification.','Boundary process samples do not establish full-run peaks.','Current unbounded comparison arm was not collected; historical99 source epoch differs.','Second physical audio endpoint remains DEFERRED_NOT_RUN.']}
status['next'].insert(0,'For future mixed Workbench memory collection, use the source-bound bounded-observer runner; completed cycle/query histories must not remain in the measured process. Current39 cycles preserve all40 original assertions and pass resource/work checks; memory qualification remains incomplete. Reuse this evidence without repeating the unchanged run; do not infer causal product RSS improvement or relax budgets.')
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
workflow=workflow_path.read_text(encoding='utf-8');heading='# 引擎框架开发方法\n\n';assert workflow.startswith(heading)
s=record['summary']
paragraph=f"2026-10-12 R16采集器历史记录保留修正：旧逐记录写入仍在受测主进程保留全部周期/进程查询；新有界采集器只保留计数和当前记录，退出后重建汇总。原99周期/199查询真实Electron回放中，历史负载保留由99/199降到0/0，11880帧/75542 tick及完整汇总逐字节一致，原40断言不变，4组反例通过；原失败基线及两次预检失败保留。当前完整Workbench固定9预热+30测量周期完成4680帧、{s['ticks']} tick、1248对音频启动/停止、79次进程边界观测，资源/工作量检查通过；关闭最大{s['closeMaxMs']:.4f}ms，边界RSS峰值{s['boundaryRssPeakMiB']:.4f}MiB，RSS提示{s['rssAlert']}。独立原始文件/进程输出/同DPI趋势/源绑定复核见[有界采集器记录](../{receipt['path']})。后续混合内存采集使用`node scripts/engine/check-r16-bounded-observer-workbench.mjs`并先核对冻结源；旧采集器及历史证据保持。单父进程和边界采样不构成完整峰值/重复性/趋势资格，旧99周期源时代不同，不能据此声称产品RSS已修复；预算和正式33/48不改，第二物理音频继续暂缓。\n\n"
workflow_path.write_text(heading+paragraph+workflow[len(heading):],encoding='utf-8')
assert before=={p:sha(ROOT/p) for p in protected} and read(status_path)['formalProgress']==formal
(path.parent/'registration.json').write_text(json.dumps({'status':'PASS','record':receipt,'protected':before,'formalProgress':formal,'updated':{str(p.relative_to(ROOT)):sha(p) for p in [status_path,workflow_path]}},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'status':'PASS','record':receipt,'formalProgress':formal,'protected':len(protected)},ensure_ascii=False))
