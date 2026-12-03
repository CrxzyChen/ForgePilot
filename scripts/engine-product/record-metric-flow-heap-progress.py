"""Record current sampled allocation evidence without completing memory acceptance."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
hashes = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path):
    path = Path(path).resolve()
    hashes[str(path)] = sha(path)
    return read(path)


def verify(bindings):
    for path, expected in bindings.items():
        assert sha(path) == expected, path
        hashes[str(Path(path).resolve())] = expected


folder = ROOT/'artifacts/engine-product/N08/studio-metric-flow-gpu-heap-L9MCLS'
receipt = bind(folder/'result.json')
heap = bind(folder/'native-heap-analysis.json')
assert receipt['status'] == 'COLLECTED_DIAGNOSTIC' and receipt['workloadStatus'] == 'PASS'
assert receipt['completedCycles'] == 39 and receipt['exit'] == 0 and not receipt['timedOut']
assert not receipt.get('heapFailure') and receipt['changedInputs'] == []
assert receipt['heapOptions'] == dict(mode='gpu', samplingRate=262144, stackMode='native-with-thread-names')
assert len(receipt['heapCoverage']) == 9 and all(r['allocationRows'] > 0 for r in receipt['heapCoverage'])
assert heap['status'] == 'ANALYZED_DIAGNOSTIC' and len(heap['samples']) == 9
assert heap['requestedAddresses'] == heap['resolvedAddresses'] == 502
verify(heap['hashes'])
actor = bind(folder/'workbench-result.json')
assert actor['status'] == 'PASS' and actor['errors'] == actor['consoleErrors'] == []
assert actor['cycles'] == 39 and actor['cases'][0]['frames'] == 4680
gate_path = ROOT/'artifacts/engine-functional/N08/studio-paint-path-workbench/run-p8IfxN/result.json'
gate = bind(gate_path)
assert gate['status'] == 'PASS' and len(gate['cases']) == 1
assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
verify(gate['hashes']); verify(gate['artifactHashes'])
paths_path = ROOT/'artifacts/engine-product/N08/studio-observer-async-workbench-5NiqmY/paint-path-analysis.json'
paths = bind(paths_path)
assert paths['status'] == 'ANALYZED_DIAGNOSTIC' and len(paths['rows']) == 3
verify(paths['hashes'])
frames = heap['frames']


def category(allocation):
    names = [frames[k]['name'] for k in allocation['stack']]
    if any('SkPathData::RRect' in name for name in names):
        return 'decoded-rounded-path-data'
    if any('cc::ServicePaintCache::PutPath' in name for name in names):
        return 'service-paint-cache-map-entry'
    if any('SkPathData::' in name or 'SkPath::ReadFromMemory' in name for name in names):
        return 'other-decoded-path-data'
    if any('SkGlyph' in name or 'SkStrike' in name or 'GrAtlas' in name or 'GrPlot::' in name for name in names):
        return 'glyph-or-atlas'
    if any('rx::Buffer11' in name or 'rx::TextureStorage11' in name or 'rx::Renderer11::createTextureStorage' in name for name in names):
        return 'angle-buffer-or-texture'
    return 'other-sampled-native'


rows = []
for sample in heap['samples']:
    groups = {}
    for allocation in sample['allocations']:
        key = category(allocation)
        groups[key] = groups.get(key, 0)+allocation['estimatedBytes']
    assert sum(groups.values()) == sample['estimatedLiveBytes']
    rows.append(dict(cycle=sample['cycle'], dpi=sample['dpi'], estimatedLiveBytes=sample['estimatedLiveBytes'],
                     disjointEstimatedBytes=groups, allocationRows=len(sample['allocations'])))
comparisons = []
for dpi in [1, 1.5, 2]:
    selected = [r for r in rows if r['dpi'] == dpi]
    assert len(selected) == 3
    first, last = selected[0]['disjointEstimatedBytes'], selected[-1]['disjointEstimatedBytes']
    delta = {k: last.get(k, 0)-first.get(k, 0) for k in first.keys() | last.keys()}
    assert sum(delta.values()) == selected[-1]['estimatedLiveBytes']-selected[0]['estimatedLiveBytes']
    comparisons.append(dict(dpi=dpi, cycles=[r['cycle'] for r in selected], estimatedCategoryDeltaBytes=delta))
hashes[str(Path(__file__).resolve())] = sha(__file__)
out = Path(tempfile.mkdtemp(prefix='metric-flow-heap-progress-', dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='metric-flow-heap-progress/1', status='COMPLETE_CURRENT_DIAGNOSTICS_NUMERIC_PENDING', qualification='NOT_RUN',
              heapReceipt=str(folder/'result.json'), heapAnalysis=str(folder/'native-heap-analysis.json'),
              pathGate=str(gate_path), pathAnalysis=str(paths_path), rows=rows, comparisons=comparisons,
              pathInventories=[dict(dpi=r['dpi'], commands=r['commandCount'], roundedShapePaths=len(r['roundedShapePaths']),
                                    geometryMatched=sum(bool(p['candidates']) for p in r['roundedShapePaths'])) for r in paths['rows']],
              hashes=hashes, limitations=[
                  'Current candidate completed 39 lifetimes/4680 frames with nine sampled GPU heaps; all 502 Electron addresses resolved against the exact local symbol module.',
                  'Weighted sampled allocation rows are disjoint; they are not exact native allocations or Windows private-byte accounting. All decreases remain in the raw analysis.',
                  'Paused paint command geometry points to SVG rectangles and Studio diagnostic buttons. It does not prove repeated repaint or attribute all growing OS commit.',
                  'No attached-spare canvas implementation was made: original full-DOM failure atomicity and capacity assertions rule out the proposed simple version.',
                  'The unprofiled oqonewji matrix remains PASS/FAIL with third window NOT_RUN; hearing remains owner-deferred. No installation or publication.'])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = ROOT/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-01')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'] = list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),
    'docs/development/contracts/N08-METRIC-FLOW-GPU-HEAP.json', 'docs/development/contracts/N08-STUDIO-PAINT-PATH-INVENTORY.json']))
task['implementation']['completed'].append('当前 metric-flow 候选完成一次 39 生命周期/4680 帧 GPU 稀疏堆诊断，9 份堆记录完整、502/502 个 Electron 地址精确匹配本地符号。三 DPI 同组端点的加权活分配估计变化分别为 +1.75/+2.25/+3 MiB，圆角 SkPathData::RRect/DrawPath 解码路径均含 +0.75 MiB 估计变化；不等同于 OS 私有提交。随后三生命周期普通入口保留 360 帧/6 像素对照/40 断言/audio32/退出，取得三份实际 document-layer 命令清单；每份 234 个 drawPath、34 个圆角形状候选，几何对应主要为 Studio SVG 矩形和诊断按钮，未匹配及歧义保留。')
task['implementation']['remaining'].append('沿当前圆角 DrawPath 栈与 Studio 图标/诊断按钮的真实绘制失效、缓存复用路径实施修复，先证明重复分配来源，保留外观、交互和失败原子性。不要把暂停态几何关联当作重复绘制或全部内存因果；当前内存失败不变，禁止不变候选的有利重采样。')
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], comparisons=comparisons)))
