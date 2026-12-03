import hashlib,json,shutil
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
record_path=ROOT/'artifacts/engine-functional/r16-ui-normal-retention/record-vuyzg1au/record.json'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
record=read(record_path)
assert record['status']=='SCOPED_NORMAL_RENDERER_RECLAMATION_OBSERVED'
assert record['parents']==3 and record['cycles']==117 and record['changedPublications']==1404
assert len(record['corruptionControls'])==4 and all(v['status']=='REJECTED' for v in record['corruptionControls'])
for p,h in record['bindings'].items():assert sha(Path(p))==h,p
protected=['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/design/R17-WORKBENCH-AUTHORING-JOURNEY-v1.json']
before={p:sha(ROOT/p) for p in protected}
status_path=ROOT/'docs/testing/R16-ACCEPTANCE-V2-STATUS.json'
workflow_path=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
for p in [status_path,workflow_path]:
 backup=record_path.parent/(p.name+'.before')
 assert not backup.exists(),'Registration already attempted; inspect before rerunning'
 shutil.copyfile(p,backup)
status=read(status_path);formal=status['formalProgress'].copy()
receipt={'path':record_path.relative_to(ROOT).as_posix(),'sha256':sha(record_path)}
assert 'currentUiNormalRetention' not in status
status['receipts']['currentUiNormalRetention']=receipt
status['currentUiNormalRetention']={**receipt,'status':record['status'],'parents':3,'cycles':117,'changedPublications':1404,'corruptionControls':4,'sourceAndArtifactBindings':len(record['bindings']),'scope':record['scope'],'observation':record['interpretation'],'actorCorrection':record['actorCorrection'],'productSourceChanged':False,'qualification':'NOT_RUN','formalAdmission':False,'next':record['next']}
status['next'][0]='Current isolated UI2 normal-close observation: three real renderers each completed 39 cycles; first 38 cycles of all tracked UI owner/bitmap/canvas wrappers were naturally collected, latest storage zero. Reuse this scoped observation; next attach weak observation to current complete Workbench owner/publication lifecycle. It neither reproduces nor resolves historical RSS rebound. Do not repeat unchanged controlled probes or historical matrices; GPU association and capacity/performance remain separate.'
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
workflow=workflow_path.read_text(encoding='utf-8');heading='# 引擎框架开发方法\n\n';assert workflow.startswith(heading)
paragraph='2026-10-12 R16普通UI回收观测：三个独立真实Electron渲染器各39次正常开关、468次变化发布，共117周期/1404发布。当前UI2视图、资源、绘制面、字形缓存及真实PNG/字形位图/DOM画布使用仅弱引用观察；三个进程前38周期均自然回收，最新周期残留包装对象的画布/位图存储为零，单项固定字体缓存明确保留。初始0/3因演员读取不存在的input.closed字段失败，改为真实pending及退休后输入断言后3/3，原失败保留；独立核对4负控通过。见[普通UI回收记录](../artifacts/engine-functional/r16-ui-normal-retention/record-vuyzg1au/record.json)。受控发布/接口不是完整Workbench或原生宿主退休；未强制GC、改预算或修改产品，不能据此解释历史RSS反弹或宣称内存资格。下一步接入完整Workbench调用与订阅生命周期；正式33/48、第二物理音频暂缓不变。\n\n'
workflow_path.write_text(heading+paragraph+workflow[len(heading):],encoding='utf-8')
assert read(status_path)['formalProgress']==formal
assert before=={p:sha(ROOT/p) for p in protected}
verification={'status':'PASS','bindings':len(record['bindings']),'protected':before,'formalProgress':formal,'record':receipt,'updated':{str(p.relative_to(ROOT)):sha(p) for p in [status_path,workflow_path]}}
(record_path.parent/'registration.json').write_text(json.dumps(verification,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(verification,ensure_ascii=False))
