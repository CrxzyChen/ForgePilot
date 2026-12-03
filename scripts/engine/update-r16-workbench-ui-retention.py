import hashlib,json,shutil
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
record_path=ROOT/'artifacts/engine-functional/r16-workbench-ui-retention/record-3cqntlr0/record.json'
record=read(record_path);assert record['status']=='SCOPED_WORKBENCH_UI_RECLAMATION_OBSERVED'
assert record['summary']['cycles']==39 and record['summary']['observedChangedTexts']==468
assert len(record['corruptionControls'])==4 and all(v['status']=='REJECTED' for v in record['corruptionControls'])
protected=['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json']
before={p:sha(ROOT/p) for p in protected}
prepared=read(Path(record['prepared']))
for p,h in prepared['sources'].items():assert sha(ROOT/p)==h,p
status_path=ROOT/'docs/testing/R16-ACCEPTANCE-V2-STATUS.json';workflow_path=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
for p in [status_path,workflow_path]:
 target=record_path.parent/(p.name+'.before');assert not target.exists(),'Inspect previous registration before retry';shutil.copyfile(p,target)
status=read(status_path);formal=status['formalProgress'].copy();assert formal=={'accepted':33,'total':48,'R16':'3/6','R17':'0/6'}
assert 'currentWorkbenchUiRetention' not in status
receipt={'path':record_path.relative_to(ROOT).as_posix(),'sha256':sha(record_path)}
status['receipts']['currentWorkbenchUiRetention']=receipt
status['currentWorkbenchUiRetention']={**receipt,'status':record['status'],'parents':1,'cycles':39,'observedChangedTexts':468,'uniqueTokens':39,'sourceAndArtifactBindings':len(record['bindings']),'corruptionControls':4,'maxSurvivingClosedViews':record['summary']['maxAlive']['view'],'finalSurvivingClosedViews':2,'finalOldestLiveViewCycle':37,'allSurvivingTrackedStorageZero':True,'scope':record['scope'],'observation':'Views/resources/surfaces/glyph caches from cycles 0–36 were naturally reclaimed. Last two view owners remained; image/glyph/canvas wrappers only from cycle 38 remained. All closed tracked storage and registered font owners were zero. Actual renderer used heap was 16451748 initially and 15500576 finally while capacity grew from 21970944 to 44040192 bytes; diagnostic observations, not RSS qualification or a new tolerance.','actorCorrection':record['actorCorrection'],'productSourceChanged':False,'qualification':'NOT_RUN','formalAdmission':False,'remaining':record['remaining']}
status['currentUiNormalRetention']['subsequentWorkbenchObservation']=receipt
status['next'][0]='Current isolated UI2 and complete Workbench UI-only weak observations show natural reclamation of closed UI owner/bitmap/canvas wrappers; reuse both receipts. Remaining R16 retention work must investigate main/renderer/native allocation capacity and the original mixed UI/audio workload, not assume UI wrapper leakage or repeat this unchanged 39-cycle probe. Historical 99-cycle RSS rebound and missing GPU presented-frame association/capacity/performance remain unresolved; no tolerance adjustment.'
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
workflow=workflow_path.read_text(encoding='utf-8');heading='# 引擎框架开发方法\n\n';assert workflow.startswith(heading)
paragraph='2026-10-12 R16完整Workbench UI回收观测：当前完整应用隔离副本仅以附加弱引用观察器重建renderer，真实React所有者、preload订阅、IPC/Worker及原生UI发布路径完成39次运行停止、468次原生文字变化和真实画布墨迹检查；39个旧资源令牌全部按NATIVE_UI_SESSION_STALE拒绝。末轮前37周期视图/资源/绘制面/字形缓存已自然回收，仅最后两轮视图所有者仍可见；位图/画布仅最新轮残留，全部存储及字体所有权清零。独立核对15199绑定/4负控；初始重复attach调试器的0/1失败保留，仅修正演员复用已有连接后1/1。见[Workbench UI回收记录](../artifacts/engine-functional/r16-workbench-ui-retention/record-3cqntlr0/record.json)。UI-only探针没有原32音轨负载，观察会扰动内存；堆使用量首末16,451,748→15,500,576字节而容量21,970,944→44,040,192，不能替代原混合负载RSS资格或改变容差。未修改产品、安装或重启活动客户端；后续聚焦宿主/原生分配容量及原混合负载归因，GPU完整帧关联/容量性能仍待完成。正式33/48和第二物理音频暂缓不变。\n\n'
workflow_path.write_text(heading+paragraph+workflow[len(heading):],encoding='utf-8')
assert before=={p:sha(ROOT/p) for p in protected};assert read(status_path)['formalProgress']==formal
attempt=ROOT/'artifacts/engine-functional/r16-workbench-ui-retention/run-yluUTg/auditor-before-path-fix.py'
registration={'status':'PASS','record':receipt,'protected':before,'formalProgress':formal,'auditorCorrection':{'firstFailure':'KeyError: scripts/engine/check-r16-workbench-ui-retention.mjs; snapshot keys use absolute argv path. Normalize by resolved path; observation assertions unchanged.','original':str(attempt),'sha256':sha(attempt)},'executions':{'prepare':'d6de08 / 77b8cf exit 0','initialCollection':'af6c22 exit 1','currentCollection':'32951c / 893e48 exit 0','initialAudit':'2dedd3 exit 1','currentAudit':'97b06a / fae9b8 exit 0','syntax':'4c8be2 / eb3939 / 32c158 exit 0'},'updated':{str(p.relative_to(ROOT)):sha(p) for p in [status_path,workflow_path]}}
(record_path.parent/'registration.json').write_text(json.dumps(registration,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'status':'PASS','record':receipt,'formalProgress':formal,'protected':len(protected)},ensure_ascii=False))
