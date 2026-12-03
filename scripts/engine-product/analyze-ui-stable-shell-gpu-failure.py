"""Attribute the retained failed window using its existing timed observations."""
import hashlib
import json
from pathlib import Path
import statistics
import tempfile

ROOT=Path(__file__).resolve().parents[2]
folder=ROOT/'artifacts/engine-product/N08/studio-startup-memory-matrix-hbghnpxk'
hashes={}
def sha(p):
    with Path(p).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
def bind(p):
    p=Path(p).resolve();hashes[str(p)]=sha(p);return json.loads(p.read_text(encoding='utf8'))
matrix=bind(folder/'result.json')
assert matrix['status']=='INCOMPLETE_OR_FAILED' and matrix['changedInputs']==[] and matrix['environmentStable']
assert len(matrix['windows'])==3 and matrix['notRunRepetitions']==[]
assert [r['numeric']['status'] for r in matrix['windows']]==['PASS_SCOPED_MEMORY_CHECKS','PASS_SCOPED_MEMORY_CHECKS','FAIL_SCOPED_MEMORY_CHECKS']
p=folder/'repetition-3';cycles=bind(p/'cycles.json');numeric=bind(p/'numeric-result.json');timeline=bind(p/'timeline/final.json')
assert len(cycles)==39 and sum(c['completedFrames'] for c in cycles)==4680
assert timeline['status']=='PASS' and timeline['coverage']=='COMPLETE_SAMPLED_WINDOW' and timeline['completeSamples']==6129
assert numeric['numeric']['errors']==[]
assert numeric['numeric']['failures']==[dict(code='FAIL_PRIVATE_COMMIT_DRIFT',dpi=1.5,indices=['treeEndpoint','treeSlopeWindow','positiveOwnerEndpoints','positiveOwnerSlopeWindows'])]
gpu=next(r for r in cycles[0]['afterClose'] if r['type']=='GPU')
owner=next(r for r in cycles[0]['afterCloseTree']['processes'] if r['pid']==gpu['pid'])
identity=(owner['pid'],owner['birthFileTime100ns']);assert identity==(30304,'134367433326226647')
def selected(observation):
    rows=[r for r in observation['processes'] if (r['pid'],r['birthFileTime100ns'])==identity]
    assert len(rows)==1 and rows[0]['status']=='MEASURED'
    return rows[0]['privateBytes']/2**20
sample_path=p/'timeline/samples.jsonl';hashes[str(sample_path)]=sha(sample_path);samples=[]
with sample_path.open(encoding='utf8') as stream:
    for line in stream:
        row=json.loads(line);obs=row['sample']['observation']
        if not any((r['pid'],r['birthFileTime100ns'])==identity for r in obs['processes']):continue
        samples.append(dict(beforeUnixNs=int(obs['beforeUnixNs']),gpuMiB=selected(obs),nativeSessionLive=any(r['name'] in ['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe'] for r in obs['processes'])))
rows=[]
for c in cycles:
    end=int(c['afterCloseTree']['afterUnixNs'])
    nearby=[dict(offsetMs=(r['beforeUnixNs']-end)/1e6,gpuMiB=r['gpuMiB'],nativeSessionLive=r['nativeSessionLive']) for r in samples if abs(r['beforeUnixNs']-end)<=250_000_000]
    rows.append(dict(cycle=c['cycle'],dpi=c['liveTransitionDpi'],beforeCloseGpuMiB=selected(c['beforeCloseTree']),afterCloseGpuMiB=selected(c['afterCloseTree']),nearby=nearby))
selected_rows=[r for r in rows if r['dpi']==1.5 and r['cycle']>=9]
assert [r['cycle'] for r in selected_rows]==list(range(9,39,3))
diagnostic_deltas={k:statistics.median(r[k] for r in selected_rows[-3:])-statistics.median(r[k] for r in selected_rows[:3]) for k in ['beforeCloseGpuMiB','afterCloseGpuMiB']}
assert diagnostic_deltas['afterCloseGpuMiB']==39.7421875
hashes[str(Path(__file__).resolve())]=sha(__file__)
out=Path(tempfile.mkdtemp(prefix='stable-shell-gpu-failure-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='ui-stable-shell-gpu-failure/1',status='FAILED_WINDOW_OWNER_CONFIRMED',qualification='NOT_RUN',matrix=str(folder/'result.json'),owner=owner,rows=rows,
    diagnosticMedianDeltasMiB=diagnostic_deltas,groups=[g for g in numeric['numeric']['groups'] if g['metric']=='privateBytes'],hashes=hashes,
    limitations=['Reuses existing records, with no new workload, idle period, forced GC or numeric retry.',
    'The largest late failed-DPI observations are already high before Stop. Treating the failure solely as the instant of disposal is unsupported.',
    'Native-session absence in adjacent 100ms samples does not establish an idle page or unchanged DPI; the next transition may already be underway.',
    'These OS counters identify GPU ownership, not its allocator/path. Current active raster/texture/cache ownership still needs direct attribution.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=json.loads(plan_path.read_text(encoding='utf8'))
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING'
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix()]))
task['implementation']['remaining'].append('稳定 DOM 第三窗 GPU 所有者已核对：PID 30304/出生标识 134367433326226647，DPI 1.5 端点增长 39.7421875 MiB；整树端点/斜率 46.96875/49.2734375 MiB，正所有者斜率 50.8989 MiB，均超 30.72 MiB。高位在 Stop 前已存在，不能归结为瞬时退出；应继续归因当前 GPU 活跃绘制/纹理/缓存持有，不能靠延长空闲或原样重跑转绿。前两窗通过、三窗全部功能/采样完整，以及旧失败均保留。')
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'],owner=identity,diagnosticMedianDeltasMiB=diagnostic_deltas)))
