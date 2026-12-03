"""Retain complete transport evidence without claiming a reproduced overload."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
path=Path(sys.argv[1]).resolve();report=read(path);analysis_path=path.parent/'transport-analysis.json';analysis=read(analysis_path);cpu_path=path.parent/'analysis.json';cpu=read(cpu_path)
assert report['status']=='COLLECTED_DIAGNOSTIC' and report['workloadStatus']=='PASS' and report['completedCycles']==39 and report['changedInputs']==[]
assert analysis['status']=='ANALYZED_DIAGNOSTIC' and analysis['transportErrors']==analysis['retainedOverloads']==[]
assert len(analysis['owners'])==78 and all(o['closed'] for o in analysis['owners'])
transport=read(report['transport']);closes=Counter()
for child in transport['children']:
    pending=child['pendingAtClose'];assert not pending['runtime'] and not pending['permit'] and not pending['requests']
    exit_rows=[r for r in child['recent'] if r['kind']=='close'];assert len(exit_rows)==1
    closes[(child['mode'],exit_rows[0]['code'],exit_rows[0]['signal'])]+=1
assert closes==Counter({('runtime',None,'SIGTERM'):39,('scheduler',0,None):39})
hashes={str(path):sha(path),str(analysis_path):sha(analysis_path),str(cpu_path):sha(cpu_path),**report['hashes'],**report['artifactHashes'],**analysis['hashes'],**cpu['hashes'],str(Path(__file__).resolve()):sha(__file__)}
for p,h in hashes.items():assert sha(p)==h,p
out=Path(tempfile.mkdtemp(prefix='studio-transport-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
metrics={name:{k:value[k] for k in ['maximumLowerMs','maximumUpperMs','maximumClockReadBracketMs']} for name,value in analysis['metrics'].items()}
result=dict(identity='studio-transport-progress/1',status='PARTIAL',qualification='NOT_RUN',formalAdmission=False,
    report=str(path),analysis=str(analysis_path),cycles=39,frames=4680,metrics=metrics,
    retirement=[dict(mode=k[0],exitCode=k[1],signal=k[2],count=v) for k,v in closes.items()],hashes=hashes,
    limitations=['The original 211.524648 ms overload did not recur; this does not establish a scheduling fix.',
      'Recorded intervals include host/OS/pipe delays. Operation prefixes not identified within the bound remain unknown.',
      '39 runtime children were intentionally SIGTERM-retired by the unchanged owner flow; only the 39 scheduler children exited with code 0. No pending requests remained.',
      'The changed-code numeric matrix is separate. No CPU, latency, memory or whole N08 acceptance follows from this diagnostic.'])
out.write_text(json.dumps(result,indent=2),encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING'
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),'docs/development/contracts/N08-STUDIO-TRANSPORT-ATTRIBUTION.md','docs/development/contracts/N08-HISTORY-STREAM-STUDIO-QUALIFICATION.json']))
prefix='Studio 管道耗时归因：'
task['implementation']['completed']=[s for s in task['implementation']['completed'] if not s.startswith(prefix)]+[
 prefix+'新构建 39 生命周期/4680 变化画面通过；许可到完成写入最大 21.1961ms、完整原生回复最大 30.9470ms。39 调度进程 exit 0，39 运行时按原停止流程 SIGTERM 回收，均无未完成请求。原 211.524648ms 超限未复现，不声明调度修复或内存资格。']
task['implementation']['remaining']=[s for s in task['implementation']['remaining'] if not s.startswith('主线程 CPU 诊断未复现调度积压；需补充')]+[
    '历史分段写入修正后的新构建正执行一次固定三窗口 Studio 数值矩阵；保留旧超限，按各窗口实际功能、样本、增长、峰值和退出结果验收，不拼接旧窗口或追加第四次。']
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status='PARTIAL',taskStatus=task['status'])))
