"""Record complete sampled attribution without erasing numeric/diagnostic failures."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
hashes={}

def sha(p):
    with Path(p).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()

def bind(p):
    p=Path(p).resolve();hashes[str(p)]=sha(p);return read(p)

def verify(bindings):
    for p,h in bindings.items():assert sha(p)==h,p;hashes[str(Path(p).resolve())]=h

folder=ROOT/'artifacts/engine-product/N08/studio-gpu-native-heap-sparse-gFaaxQ'
receipt=bind(folder/'result.json');heap=bind(folder/'native-heap-analysis.json');allocators=bind(folder/'gpu-allocation-analysis.json')
assert receipt['status']=='COLLECTED_DIAGNOSTIC' and receipt['workloadStatus']=='PASS' and receipt['completedCycles']==39
assert receipt['changedInputs']==[] and receipt['exit']==0 and not receipt['timedOut'] and not receipt.get('heapFailure')
assert receipt['heapOptions']==dict(mode='gpu',samplingRate=262144,stackMode='native-with-thread-names')
assert len(receipt['heapCoverage'])==9 and all(r['allocationRows']>0 for r in receipt['heapCoverage'])
for d in [heap,allocators]:assert d['status']=='ANALYZED_DIAGNOSTIC' and len(d['samples'])==9;verify(d['hashes'])
assert heap['requestedAddresses']==heap['resolvedAddresses']==432
assert len(heap['comparisons'])==9
actor=bind(folder/'workbench-result.json');cycles=bind(folder/'cycles.json')
assert actor['status']=='PASS' and actor.get('failure') is None and actor['errors']==actor['consoleErrors']==[]
assert actor['cycles']==39 and actor['cases'][0]['frames']==4680 and len(cycles)==39
assert sum(c['completedFrames'] for c in cycles)==4680
preflight_path=ROOT/'artifacts/engine-functional/N08/studio-gpu-native-heap-sparse/run-Zw29ns/result.json';preflight=bind(preflight_path)
assert preflight['status']=='PASS' and len(preflight['cases'])==2 and all(c['status']=='PASS' for c in preflight['cases'])
assert preflight['failures']==preflight['skips']==preflight['changedInputs']==[]
verify(preflight['hashes']);verify(preflight['artifactHashes'])
prior_path=ROOT/'artifacts/engine-product/N08/gpu-native-heap-progress-3j_mto4r/result.json';prior=bind(prior_path)
assert prior['status']=='PARTIAL_FAILED_DIAGNOSTIC_PRESERVED';verify(prior['hashes'])
prep_path=ROOT/'artifacts/engine-product/N08/gpu-native-heap-sparse-preflight-method-pth9cqpt/failure.json';prep=bind(prep_path)
assert prep['status']=='PREPARATION_FAILED_NO_WORKLOAD' and sha(prep['snapshot'])==prep['sha256'];hashes[prep['snapshot']]=prep['sha256']
frames=heap['frames'];rows=[]
def category(allocation):
    names=[frames[k]['name'] for k in allocation['stack']]
    if any('cc::ServicePaintCache::PutPath' in name for name in names):return 'service-paint-cache-map-entry'
    if any('SkPathData::' in name or 'SkPath::ReadFromMemory' in name for name in names):return 'decoded-paint-path-data'
    if any('SkGlyph' in name or 'SkStrike' in name or 'GrAtlas' in name or 'GrPlot::' in name for name in names):return 'glyph-or-atlas'
    if any('rx::Buffer11' in name or 'rx::TextureStorage11' in name or 'rx::Renderer11::createTextureStorage' in name for name in names):return 'angle-buffer-or-texture'
    return 'other-sampled-native'
for sample in heap['samples']:
    groups={}
    for allocation in sample['allocations']:
        key=category(allocation);groups[key]=groups.get(key,0)+allocation['estimatedBytes']
    assert sum(groups.values())==sample['estimatedLiveBytes']
    rows.append(dict(cycle=sample['cycle'],dpi=sample['dpi'],estimatedLiveBytes=sample['estimatedLiveBytes'],disjointEstimatedBytes=groups,allocationRows=len(sample['allocations'])))
comparisons=[]
for dpi in [1,1.5,2]:
    selected=[r for r in rows if r['dpi']==dpi];assert len(selected)==3
    first,last=selected[0]['disjointEstimatedBytes'],selected[-1]['disjointEstimatedBytes']
    delta={k:last.get(k,0)-first.get(k,0) for k in first.keys()|last.keys()}
    assert sum(delta.values())==selected[-1]['estimatedLiveBytes']-selected[0]['estimatedLiveBytes']
    comparisons.append(dict(dpi=dpi,cycles=[r['cycle'] for r in selected],estimatedCategoryDeltaBytes=delta))
hashes[str(Path(__file__).resolve())]=sha(__file__)
out=Path(tempfile.mkdtemp(prefix='gpu-sparse-heap-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='gpu-sparse-heap-progress/1',status='COMPLETE_SAMPLED_DIAGNOSTIC_NUMERIC_PENDING',qualification='NOT_RUN',
    receipt=str(folder/'result.json'),heapAnalysis=str(folder/'native-heap-analysis.json'),allocatorAnalysis=str(folder/'gpu-allocation-analysis.json'),
    cycles=39,frames=4680,sealedHeaps=9,resolvedElectronAddresses=432,rows=rows,comparisons=comparisons,
    preservedFailedDiagnostic=str(prior_path),preservedPreparationFailure=str(prep_path),hashes=hashes,
    limitations=['Complete current diagnostic coverage and exact module symbol matching; no product memory qualification or scheduler fix.',
    'All category totals are disjoint weighted live samples, not exact allocation or Windows private bytes. An absent sampled site does not prove absence of allocation.',
    'Decoded path data and ServicePaintCache map nodes recur among growing sampled sites; their upstream DOM/Canvas source and full contribution to failed OS growth are not yet established.',
    'The 64 KiB workload failure and original numeric failure remain failures. The new interval completed once, which does not establish causality for earlier overload.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),'docs/development/contracts/N08-GPU-NATIVE-HEAP-SPARSE.json']))
prefix='完整 GPU 堆采样诊断：'
task['implementation']['completed']=[s for s in task['implementation']['completed'] if not s.startswith(prefix)]+[prefix+'采样间隔从 64KiB 改为 256KiB 后，实际普通入口完成 39 生命周期/4680 帧/9 堆记录，原功能、退出和输入绑定通过，432/432 个 Electron 地址解析。绘制路径数据与 ServicePaintCache 节点出现在增长样本中；仅为带采样误差的定位依据，未证明原 2.11s 欠账原因，也未解除内存数值失败。']
task['implementation']['remaining']=[s for s in task['implementation']['remaining'] if not s.startswith('GPU 原生堆采样需') and not s.startswith('GPU 绘制路径的')]
task['implementation']['remaining'].append('GPU 绘制路径的上游来源与失效机制仍需定位：完整稀疏堆样本已取得，但不能将 SkPath/ServicePaintCache 增长直接归因于某个 UI 或视为全部 OS 私有提交增长。核对真实绘制失效和缓存复用后实施有依据的修复，再以原预算和原负载验收；历史诊断失败、内存失败继续保留。')
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'],comparisons=comparisons)))
