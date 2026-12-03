"""Record a complete diagnostic without erasing the earlier scheduling failure."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
path=Path(sys.argv[1]).resolve(); report=read(path); analysis_path=path.parent/'analysis.json'; analysis=read(analysis_path)
assert report['status']=='COLLECTED_DIAGNOSTIC' and report['changedInputs']==[]
assert report['workloadStatus']=='PASS' and report['completedCycles']==39
assert analysis['status']=='ANALYZED_DIAGNOSTIC' and analysis['clockBracketConsistent']
assert analysis['failure'] is None and analysis['qualification']=='NOT_RUN'
profile=read(report['profile']); cycles=read(path.parent/'cycles.json')
assert len(cycles)==39 and sum(len(c['frames']) for c in cycles)==4680
hashes={str(path):sha(path),str(analysis_path):sha(analysis_path),**report['hashes'],**report['artifactHashes'],**analysis['hashes'],str(Path(__file__).resolve()):sha(__file__)}
for p,h in hashes.items():assert sha(p)==h,p
intervals=analysis['runningFrameIntervals']
running_gaps=[r for r in profile['records'] if r['kind']=='event-loop-gap' and any(r['start']<f['lastFrameAt'] and r['start']+r['durationMs']>f['firstFrameAt'] for f in intervals)]
out=Path(tempfile.mkdtemp(prefix='studio-host-attribution-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='studio-host-attribution-progress/1',status='PARTIAL',qualification='NOT_RUN',formalAdmission=False,
    report=str(path),analysis=str(analysis_path),cycles=39,frames=4680,cpuSamples=analysis['samples'],maximumGapMs=analysis['maximumGapMs'],
    maximumGapIntersectingFrameIntervalMs=max(r['durationMs'] for r in running_gaps),maximumGcMs=max(r['durationMs'] for r in profile['records'] if r['kind']=='gc'),
    hashes=hashes,limitations=['The 211.524648 ms overload in the prior unprofiled matrix was not reproduced; its failed third window remains failed.',
        'This diagnostic cannot qualify memory, frame latency or scheduling. Child-runtime turnaround and native/OS scheduling remain unobserved.',
        'A gap crossing a captured-frame boundary may include pause or close work; interval overlap alone does not establish its owner.'])
out.write_text(json.dumps(result,indent=2),encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json'; plan=read(plan_path); task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING'
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix()]))
prefix='Studio 主线程停顿归因：'
task['implementation']['completed']=[s for s in task['implementation']['completed'] if not s.startswith(prefix)]+[
    prefix+'39 个生命周期、4680 个变化画面及原断言通过；419850 个 CPU 样本与 663 个自然 GC 记录完整，主线程最大间隔 185.535ms 位于启动阶段，与运行帧区间相交的最大间隔 43.339ms，GC 最大 9.910ms。未复现旧 211.525ms 积压，诊断不替代数值验收。']
task['implementation']['remaining']=list(dict.fromkeys(task['implementation']['remaining']+[
    '主线程 CPU 诊断未复现调度积压；需补充普通调度 permit→advance→complete 及原生运行时往返的有界观察，不能将未复现写为已修复或重试数值直到通过。']))
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status='PARTIAL',taskStatus=task['status'])))
