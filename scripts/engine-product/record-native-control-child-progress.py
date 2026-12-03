"""Preserve incomplete observer admission while retaining the covered child data."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
path=Path(sys.argv[1]).resolve(); report=read(path); analysis_path=path.parent/'child-analysis.json'; analysis=read(analysis_path)
assert report['status']=='INCOMPLETE' and set(report['errors'])=={'CHILD_OBSERVATION_INCOMPLETE','CHILD_BOUNDARY_COVERAGE:0'}
assert analysis['status']=='ANALYZED_PARTIAL_DIAGNOSTIC'
aux=next(c for c in analysis['children'] if c['parentThreadId']!=0)
assert aux['status']=='RECORDED_DIAGNOSTIC' and aux['errors']==aux['missingBoundaryObservations']==[]
parent=next(c for c in analysis['children'] if c['parentThreadId']==0)
assert parent['missingBoundaryObservations']==[['restore','end',2]]
assert len(parent['requestErrors'])==1 and parent['requestErrors'][0]['code']=='ERR_WORKER_NOT_RUNNING'
assert len(parent['exits'])==1 and parent['exits'][0]['code']==0
exit_lag=parent['exits'][0]['monotonicMs']-parent['requestErrors'][0]['monotonicMs']
assert 0<=exit_lag<100
hashes={str(path):sha(path),str(analysis_path):sha(analysis_path),**report['hashes'],**report['artifactHashes'],**analysis['hashes'],str(Path(__file__).resolve()):sha(__file__)}
for p,h in hashes.items():assert sha(p)==h,p
out=Path(tempfile.mkdtemp(prefix='native-control-child-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(dict(identity='native-control-child-progress/1',status='PARTIAL',qualification='NOT_RUN',formalAdmission=False,
    report=str(path),analysis=str(analysis_path),auxiliaryWorker=aux,retainedCaptureErrors=report['errors'],requestWorkerExitAfterErrorMs=exit_lag,hashes=hashes,
    limitations=['The original 2D private-commit failure remains. Complete auxiliary-Worker counters do not explain native/external allocation ownership.',
        'Parent request-Worker final boundary remains missing; a normal exit 5.2621 ms after ERR_WORKER_NOT_RUNNING explains the timing but does not replace its missing sample.']),indent=2),encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json'; plan=read(plan_path); task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING'
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),'docs/development/contracts/N08-NATIVE-CONTROL-CHILD-WORKERS.json']))
prefix='控制进程辅助 Worker 归因：'
task['implementation']['completed']=[s for s in task['implementation']['completed'] if not s.startswith(prefix)]+[
    prefix+'原 4 项功能检查及 920 个进程采样通过；辅助 Worker 八个测量边界齐全，测量组物理堆中位数 6.25–7.625 MiB、external 约 3.417 MiB。父线程观察请求 Worker 在退出时缺最后边界并记录 ERR_WORKER_NOT_RUNNING，整体诊断仍 INCOMPLETE，不转为内存资格。']
task['implementation']['remaining']=list(dict.fromkeys(task['implementation']['remaining']+[
    '辅助 Worker 的完整测量组尚不能解释整进程提交增长；下一步应观察包括已回收对象的分配流量或原生分配归属，保留父线程退出边界缺失，不重复采集同一存活堆证据。']))
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status='PARTIAL',taskStatus=task['status'])))
