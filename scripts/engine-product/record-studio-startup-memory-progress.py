"""Record completed native-root windows without promoting scoped checks to acceptance."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
matrix_path=Path(sys.argv[1]).resolve();matrix=read(matrix_path)
assert matrix['identity']=='engine-studio-startup-memory-matrix/1'
assert matrix['status'] in ['PASS_SCOPED_MEMORY_CHECKS','INCOMPLETE_OR_FAILED']
hashes={str(matrix_path):sha(matrix_path)}
for p,h in matrix['hashes'].items():
    assert sha(p)==h,p
    hashes[p]=h
assert matrix['changedInputs']==[]
rows=[]
for row in matrix['windows']:
    collected=row['collected'];directory=Path(collected['directory'])
    summary=dict(repetition=collected['repetition'],collection=collected['status'],failure=collected['failure'])
    if collected['status']=='PASS_SAMPLED_WINDOW':
        cycles=read(directory/'cycles.json');timeline=read(directory/'timeline/final.json');launch=read(directory/'launch.json')
        assert len(cycles)==39 and sum(c['completedFrames'] for c in cycles)==4680
        assert launch['exitCode']==launch['terminalExitCode']==0
        assert timeline['coverage']=='COMPLETE_SAMPLED_WINDOW' and timeline['status']=='PASS'
        assert not any(timeline[k] for k in ['unavailableSamples','skippedSlots','lateSamples','overlongSamples','identityFailures','changedInputs'])
        numeric=row['numeric'];work=numeric.get('observedResourceAndWork')
        if work:
            assert work['observedResourceAndWorkChecks']=='PASS' and work['failures']==[]
        summary.update(cycles=39,frames=4680,samples=timeline['completeSamples'],bootstrap=dict(pid=launch['pid'],birth=launch['birth']),runtime=launch['runtimeBinding']['image'],
            numeric=numeric['status'],numericErrors=numeric.get('error'),numericFailures=numeric.get('numeric',{}).get('failures'),
            peaks=numeric.get('peaks'),groups=numeric.get('numeric',{}).get('groups'),helperProofs=numeric.get('lifecycleComparisons'))
        for p in [directory/'cycles.json',directory/'launch.json',directory/'timeline/final.json',directory/'numeric-result.json']:
            hashes[str(p)]=sha(p)
    else:
        for name in ['workbench-result.json','timeline/final.json','failure-state.json','failure-runtime.json']:
            p=directory/name
            if p.exists():
                raw=read(p);hashes[str(p)]=sha(p)
                if name=='workbench-result.json':summary.update(completedCycles=raw.get('cycles'),workloadFailure=raw.get('failure'))
                if name=='timeline/final.json':summary.update(timelineStatus=raw['status'],completion=raw['completion'],writer=raw.get('writer'),sampleCount=raw.get('completeSamples'))
                if name=='failure-runtime.json':summary['runtimeFailure']=raw
    io_path=directory/'observer-io.jsonl'
    if io_path.exists():
        writes=[json.loads(line) for line in io_path.read_text(encoding='utf8').splitlines()]
        assert [r['sequence'] for r in writes]==list(range(len(writes)))
        summary['observerIo']=dict(records=len(writes),maximumWriteMs=max(r['durationMs'] for r in writes),failures=[r for r in writes if r['status']!='WRITTEN'])
        hashes[str(io_path)]=sha(io_path)
    rows.append(summary)
out=Path(tempfile.mkdtemp(prefix='studio-startup-memory-progress-',dir=ROOT/'artifacts/engine-product/N08'))
path=out/'result.json'
for p in [Path(__file__),ROOT/'docs/development/contracts/N08-STUDIO-STARTUP-MEMORY.md']:
    hashes[str(p)]=sha(p)
result=dict(identity='engine-studio-startup-memory-progress/1',status='PARTIAL',qualification='NOT_RUN',matrix=str(matrix_path),matrixStatus=matrix['status'],
    environmentStable=matrix['environmentStable'],windows=rows,notRunRepetitions=matrix['notRunRepetitions'],
    previousFailure='artifacts/engine-product/N08/studio-complete-group-failures-y0m3w39q/result.json',previousFailurePreserved=True,
    limitations=['Scoped native-root Studio memory window, not whole N08 acceptance.','Native MCP control must satisfy its separately recorded numeric checks; Studio results do not qualify that scope.','External hearing/device deferrals remain unchanged.'],hashes=hashes)
path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
assert plan['identity']=='engine-product-development/1'
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(c['status']=='NOT_RUN' for c in task['acceptance'])
evidence=path.relative_to(ROOT).as_posix()
for p in ['docs/development/contracts/N08-STUDIO-STARTUP-MEMORY.md',evidence]:
    if p not in task['evidence']:task['evidence'].append(p)
passed=[r for r in rows if r.get('numeric')=='PASS_SCOPED_MEMORY_CHECKS']
task['implementation']['completed']=[text for text in task['implementation']['completed'] if not text.startswith('原生启动整树采集已实际运行：')]
task['implementation']['completed'].append(f'原生启动整树采集已实际运行：从暂停的 bootstrap 根开始，绑定实际 Electron PID/出生时间/映像；保留原始工作负载和 100 ms 规则。已运行 {len(rows)} 个窗口尝试，其中 {len(passed)} 个完整通过范围内数值检查；失败窗口保持失败，不计作完整窗口。详见 {evidence}，不计作 N08 整体验收。')
task['implementation']['remaining'][0]=f'旧直接 Electron 窗口的 33.95 MiB 完整分组失败和历史失败均保留。新原生根窗口状态 {matrix["status"]}，环境一致性 {matrix["environmentStable"]}；已运行 {len(rows)} 个，未运行 {matrix["notRunRepetitions"]}。按 {evidence} 的实际错误、峰值与增长继续处理，不能将部分窗口或测试结果计为整体验收。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(path),status=result['status'],matrixStatus=matrix['status'],windows=len(rows),scopedPasses=len(passed))))
