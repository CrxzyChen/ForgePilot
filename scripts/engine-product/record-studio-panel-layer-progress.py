"""Retain rejected compositor experiments and bounded current-candidate traces."""
import collections
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
hashes = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path):
    path = (ROOT/path).resolve()
    hashes[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


static_path = Path('artifacts/engine-functional/N08/studio-static-panel-workbench/run-JnYnKJ/result.json')
dynamic_path = Path('artifacts/engine-functional/N08/studio-dynamic-paint-workbench/run-LLwdLa/result.json')
trace_path = Path('artifacts/engine-functional/N08/studio-dynamic-paint-trace/run-YgpWD4/result.json')
static, dynamic, trace = [bind(p) for p in [static_path, dynamic_path, trace_path]]
assert static['status'] == dynamic['status'] == 'FAIL'
assert trace['status'] == 'PASS' and len(trace['cases']) == 1
assert trace['failures'] == trace['skips'] == trace['changedInputs'] == []
details = trace['cases'][0]['details']
assert details['cycles'] == 3 and details['frames'] == 360
assert details['staticPixelPairs'] == 6 and details['originalAssertions'] == 40
assert details['qualification'] == 'NOT_RUN'
for path, expected in trace['hashes'].items():
    assert sha(path) == expected, path
    hashes[path] = expected
pixels = []
for name, folder in [('static', 'BYMuz1'), ('dynamic', 'Rz9xOl')]:
    path = Path('artifacts/engine-product/N08/studio-observer-async-workbench-'+folder+'/panel-pixel-analysis.json')
    result = bind(path)
    assert result['status'] == 'PIXEL_OR_GEOMETRY_MISMATCH'
    assert len(result['rows']) == 3 and all(r['geometryEqual'] for r in result['rows'])
    for source, expected in result['hashes'].items():
        assert sha(source) == expected, source
        hashes[source] = expected
    pixels.append(dict(experiment=name, analysis=path.as_posix(), rows=result['rows']))
samples = bind(Path('artifacts/engine-product/N08/studio-observer-async-workbench-Rz9xOl/panel-layer-samples.json'))
assert len(samples) == 12
intervals = []
for a, b in zip(samples[::2], samples[1::2]):
    assert a['cycle'] == b['cycle'] and a['dpi'] == b['dpi']
    intervals.append(dict(cycle=a['cycle'], dpi=a['dpi'], documentPaintDelta=b['document'][0]['paintCount']-a['document'][0]['paintCount']))
assert [r['documentPaintDelta'] for r in intervals] == [0, 0, 0, 60, 60, 0]
folder = Path(details['receipt']).parent
analysis = bind(folder/'paint-analysis.json')
assert analysis['status'] == 'ANALYZED_DIAGNOSTIC' and len(analysis['rows']) == 6
for source, expected in analysis['hashes'].items():
    assert sha(source) == expected, source
    hashes[source] = expected
traces = bind(folder/'paint-traces.json')
windows = []
for row in traces['rows']:
    assert row['status'] == 'SEALED' and 0 < row['bytes'] <= 32*1024*1024
    events = bind(folder/(row['stem']+'-trace.json'))['traceEvents']
    paints = [e for e in events if e['name'] == 'Paint']
    document = [e for e in paints if e.get('args', {}).get('data', {}).get('nodeName') == '#document']
    raster = collections.Counter(e.get('args', {}).get('tileData', {}).get('layerId') for e in events if e['name'] == 'RasterTask')
    windows.append(dict(cycle=row['cycle'], frame=row['frame'], bytes=row['bytes'], documentPaintEvents=len(document), rasterTasks=sum(raster.values()), rasterLayers=[dict(layerId=k, count=v) for k, v in raster.items()]))
assert len(windows) == 6
for source in ['scripts/engine-product/check-studio-static-panel-layer.mjs', 'scripts/engine-product/check-studio-static-panel-workbench.py', 'scripts/engine-product/check-studio-dynamic-paint-workbench.py', 'docs/development/contracts/N08-STUDIO-STATIC-PANEL-LAYER.json', 'docs/development/contracts/N08-STUDIO-STATIC-PANEL-WORKBENCH.json', 'docs/development/contracts/N08-STUDIO-DYNAMIC-PAINT-LAYERS.json', 'scripts/engine-product/record-studio-panel-layer-progress.py']:
    hashes[str(ROOT/source)] = sha(ROOT/source)
candidate = bind(Path('artifacts/engine-functional/r16-memory-amendment-workbench/run-IDH3pg/candidate.json'))
for source, expected in candidate['sources'].items():
    if source.endswith(('styles.css', 'native-game-ui.css', 'native-ui-surface-v2.ts', 'native-ui-canvas-pool-v2.ts')):
        assert sha(source) == expected, source
        hashes[source] = expected
out = Path(tempfile.mkdtemp(prefix='studio-panel-layer-progress-', dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='studio-panel-layer-progress/1', status='REJECTED_EXPERIMENTS_CURRENT_TRACE_RECORDED', qualification='NOT_RUN', staticFailure=static_path.as_posix(), dynamicFailure=dynamic_path.as_posix(), traceCollection=trace_path.as_posix(), pixels=pixels, layerIntervals=intervals, traceWindows=windows, hashes=hashes, limitations=[
    'Neither experimental CSS proposal is adopted. Static-panel rounding differs at all three DPIs; dynamic-region CSS differs at DPI1 and DPI1.5. Exact pixels and original functional assertions are not relaxed.',
    'The rejected dynamic observation has an invalid assumption that a game container paintCount must increase with its independently composited child canvases. Its FAIL is preserved, not relabeled PASS.',
    'Document layer paintCount increases at DPI2 in the layer observation. Trace Paint events occur at every DPI; event counts are not interchangeable with layer counters or dirty tile coverage. Raster layer IDs in this separate trace have no verified backend-node mapping.',
    'Current-candidate trace collection passed three lifetimes, 360 changing captures, six static pairs, forty original assertions, audio and retirement. Six bounded traces do not establish the allocator cause of the failed complete memory window.',
    'No additional numeric window, forced GC, purge, budget/quality/workload reduction, installation, publication or product CSS change. N06-01-A2 remains deferred by the user.'
])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = ROOT/'docs/development/ENGINE-PLAN.json'
plan = json.loads(plan_path.read_text(encoding='utf8'))
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-01')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'] = list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix()]))
remaining = '空画布池候选上的固定合成分层实验未合入：静态诊断面板三档 DPI 均有边缘像素差异；动态区方案在 100%/150% 有像素差异，200% 的文档图层计数仍增长。当前候选六段有界绘制追踪已完成，普通入口 3 生命周期/360 帧/6 静态对/40 原断言通过；但 Paint 事件、图层 paintCount 和实际瓦片栅格化不是同一度量，不能据此证明 GPU 私有提交增长原因。后续需定位当前候选的原生分配/资源驻留，不沿用旧候选堆栈或重跑不变数值矩阵。'
if remaining not in task['implementation']['remaining']:
    task['implementation']['remaining'].append(remaining)
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], windows=windows)))
