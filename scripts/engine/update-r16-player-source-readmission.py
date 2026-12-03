import hashlib,json,shutil
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
record_path=ROOT/'artifacts/engine-functional/r16-player-source-readmission/record-xw8hiz39/record.json';record=read(record_path)
assert record['status']=='CURRENT_SCOPED_NATIVE_INPUT_GPU_CLOSE_VERIFIED'
assert record['summary']['parents']==12 and record['summary']['actions']==240 and record['summary']['gpuRawSamples']==1787
for p,h in record['hashes'].items():assert sha(p)==h,p
protected=['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/design/R16-MEASUREMENT-CONTRACT.json','docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json']
before={p:sha(ROOT/p) for p in protected}
status_path=ROOT/'docs/testing/R16-ACCEPTANCE-V2-STATUS.json';workflow_path=ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md'
for p in [status_path,workflow_path]:
 backup=record_path.parent/(p.name+'.before');assert not backup.exists(),'Inspect existing registration before retry';shutil.copyfile(p,backup)
status=read(status_path);formal=status['formalProgress'].copy();assert formal=={'accepted':33,'total':48,'R16':'3/6','R17':'0/6'}
assert 'currentPlayerSourceReadmission' not in status
receipt={'path':record_path.relative_to(ROOT).as_posix(),'sha256':sha(record_path)}
status['receipts']['currentPlayerSourceReadmission']=receipt
status['currentPlayerSourceReadmission']={**receipt,'status':record['status'],**record['summary'],'bindings':len(record['hashes']),'build':'artifacts/engine-functional/r16-player-source-readmission/prepared-4wSq2O/build-binding.json','executableSha256':'3f0c7675af46c309e91237f6d879a7ddba63691d05e296fe1faf0f8e88573d0c','currentDeclaredInputChanges':0,'priorChangedSources':39,'priorNewSources':30,'freshCompilerArtifacts':2,'reusedCompilerArtifacts':275,'scope':record['scope'],'productEditedThisStage':False,'qualification':'INCOMPLETE','formalAdmission':False,'remaining':['192 DPI remains unmeasured in this current matrix.','Studio GPU/compositor, full workload/retention/performance profiles and current fault-path readmission are separate.','Second physical audio endpoint remains DEFERRED_NOT_RUN.']}
status['currentPlayerGpuClose']['subsequentNormalPathReadmission']=receipt
status['rawProfileEvaluator']['subsequentCurrentNativeSlice']=receipt
status['next'][1]='Current native Player input/GPU-close slice is revalidated against1970 bound inputs and a fresh private Release build: original12 journeys and7 independent audit groups passed. Reuse this normal-path source readmission; do not rerun it unchanged or promote historical fault/other workload scopes. Remaining changed bindings must be routed to actually affected scopes.'
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
workflow=workflow_path.read_text(encoding='utf-8');heading='# 引擎框架开发方法\n\n';assert workflow.startswith(heading)
paragraph='2026-10-12 R16当前Player输入/GPU关闭范围重新验收：针对上一数值层发现的历史源变化，冻结1970输入（相对旧构建39变化/30新增），逐字节复制旧私有Release缓存后只重编2项、复用275项；原缓存、历史和现有程序二进制保持。当前私有Release执行未改演员的96/144DPI各三次关闭/开启观测对，共12父进程/240动作，原输入/像素/音频退休/CPU账本和GPU显式身份核对7组全通过，无失败/忽略/采集中源变化。1787条原始GPU计时与对应CPU/应用present提交逐一关联；各组输入P95最大44.4361ms，完整关闭最大154.5716ms，原预算不改。独立2629绑定及v2数值层复核见[当前源重新验收记录](../artifacts/engine-functional/r16-player-source-readmission/record-xw8hiz39/record.json)。只重新确认该正常原生路径；192DPI、Studio合成器/GPU、完整负载/趋势资格及故障路径当前重新验收仍单列，历史结果不改写。未编辑产品、安装/发布或重启用户客户端，正式33/48与第二物理音频暂缓不变。\n\n'
workflow_path.write_text(heading+paragraph+workflow[len(heading):],encoding='utf-8')
assert before=={p:sha(ROOT/p) for p in protected};assert read(status_path)['formalProgress']==formal
verification={'status':'PASS','record':receipt,'protected':before,'formalProgress':formal,'executions':{'prepare':'ed8e07 exit0','build':'aac5e4 / fedc9d exit0','collection':'040670 / 0ad616 exit0','originalAudit':'4e6377 exit0','record':'609322 exit0'},'updated':{str(p.relative_to(ROOT)):sha(p) for p in [status_path,workflow_path]}}
(record_path.parent/'registration.json').write_text(json.dumps(verification,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'status':'PASS','record':receipt,'formalProgress':formal,'protected':len(protected)},ensure_ascii=False))
