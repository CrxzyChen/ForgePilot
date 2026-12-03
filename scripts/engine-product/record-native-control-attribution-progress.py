"""Bind useful diagnostic evidence without treating it as a memory pass."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
path=Path(sys.argv[1]).resolve();report=read(path);analysis_path=path.parent/'analysis.json';analysis=read(analysis_path)
assert report['status']=='RECORDED_DIAGNOSTIC' and report['errors']==report['changedInputs']==[]
assert analysis['status']=='ANALYZED' and analysis['qualification']=='NOT_RUN'
hashes={str(path):sha(path),str(analysis_path):sha(analysis_path),**report['hashes'],**report['artifactHashes'],**analysis['hashes']}
for p,h in hashes.items():assert sha(p)==h,p
assert analysis['nativeCoverage']['status']=='COMPLETE_SAMPLED_WINDOW' and analysis['originalFunctionalCases']==4
assert {o['isMainThread'] for o in analysis['owners']}=={True,False}
assert len({o['pid'] for o in analysis['owners']})==1
failures=[]
for name,script_copy,contract_copy in [
    ('3foo2hqj','before-layout-fix.py','contract-before-layout-fix.json'),
    ('kmjxlbbc','before-full-layout-fix.py','contract-before-full-layout-fix.json'),
    ('f2h47lfa','before-root-consistency-fix.py','contract-before-root-consistency-fix.json')]:
    directory=ROOT/f'artifacts/engine-product/N08/native-control-attribution-{name}'
    failed=read(directory/'result.json');assert failed['status']=='INCOMPLETE'
    for source,snapshot in [('scripts/engine-product/diagnose-native-control-isolates.py',script_copy),('docs/development/contracts/N08-NATIVE-CONTROL-ATTRIBUTION.json',contract_copy)]:
        assert sha(directory/snapshot)==failed['hashes'][str(ROOT/source)]
        hashes[str(directory/snapshot)]=sha(directory/snapshot)
    hashes[str(directory/'result.json')]=sha(directory/'result.json');failures.append(str(directory/'result.json'))
out=Path(tempfile.mkdtemp(prefix='native-control-attribution-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
hashes[str(Path(__file__).resolve())]=sha(__file__)
owners=[dict(threadId=o['threadId'],isMainThread=o['isMainThread'],resourceLimits=o['resourceLimits'],groups=o['groups'],boundaryLagMs=o['boundaryLagMs']) for o in analysis['owners']]
out.write_text(json.dumps(dict(identity='native-control-attribution-progress/1',status='PARTIAL',qualification='NOT_RUN',report=str(path),analysis=str(analysis_path),
    owners=owners,nativeCoverage=analysis['nativeCoverage'],preservedFailures=failures,hashes=hashes,
    limitations=['Original actual-native 2D private-commit growth 23.560546875 MiB above 20.48 MiB remains failed.',
      'Observed main and request Worker heaps do not explain every byte of whole-process commit. Workspace mutex Worker and native/external allocation ownership require further attribution.',
      'Profiler weights are sampled estimates. Diagnostic counters and changed layout cannot replace unprofiled numerical acceptance.']),indent=2),encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING'
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),'docs/development/contracts/N08-NATIVE-CONTROL-ATTRIBUTION.json','docs/development/contracts/N08-STUDIO-OVERLOAD-ATTRIBUTION.md']))
prefix='原生控制进程分线程归因：'
task['implementation']['completed']=[s for s in task['implementation']['completed'] if not s.startswith(prefix)]+[prefix+'原生 MCP/Electron 的原 4 项功能检查和 922 个 100ms 采样通过，主线程与请求 Worker 分别完成记录。主线程测量组物理堆中位数约 4 MiB，请求 Worker 约 25–27 MiB；未将诊断转为数值资格，3 次诊断布局失败保留。']
task['implementation']['remaining']=list(dict.fromkeys(task['implementation']['remaining']+[
    'Studio 异步观察器矩阵前两窗通过，第三窗在 Tick 756 出现 211.524648ms 调度积压并暂停；日志正常封口，需定位主线程/运行时/主机耗时，保留 100ms 保护和原音频断言。',
    '控制进程需补齐互斥 Worker 与原生/外部分配归因；两份 JavaScript 堆记录不构成完整私有提交账目，原 2D 增长超限仍待修复。']))
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status='PARTIAL',taskStatus=task['status'])))
