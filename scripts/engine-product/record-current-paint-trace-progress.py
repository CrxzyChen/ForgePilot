"""Bind current paint traces and rejected alternatives, retaining every failure."""
import collections
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
hashes={}


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()


def bind(p):
    p=(ROOT/p).resolve();hashes[str(p)]=sha(p)
    return json.loads(p.read_text(encoding='utf8'))


def verify(values):
    for p,h in values.items():
        assert sha(p)==h,p
        hashes[str(Path(p).resolve())]=h


prior_path=Path('artifacts/engine-product/N08/paint-experiment-progress-i2c9h0hd/result.json')
prior=bind(prior_path);assert prior['status']=='EXPERIMENTS_REJECTED_PRODUCT_UNCHANGED';verify(prior['hashes'])
panel_gate_path=Path('artifacts/engine-functional/N08/studio-diagnostic-panel-layer/run-5LWqFe/result.json')
panel=bind(panel_gate_path);assert panel['status']=='FAIL' and len(panel['failures'])==1
verify(panel['hashes']);verify(panel['artifactHashes'])
panel_rows=bind(Path('artifacts/engine-product/N08/diagnostic-panel-layer-uvWhdQ/receipt.json'))['rows']
assert len(panel_rows)==18 and sum(not r['rgbaEqual'] for r in panel_rows)==12
assert all(r['geometryEqual'] for r in panel_rows)
layer_gate_path=Path('artifacts/engine-functional/N08/studio-paint-invalidation/run-VkB9bc/result.json')
layer_gate=bind(layer_gate_path);assert layer_gate['status']=='FAIL';verify(layer_gate['artifactHashes'])
layer_folder=Path('artifacts/engine-product/N08/studio-observer-async-workbench-PfATGX')
recovery=bind(layer_folder/'contract-recovery.json')
assert sha(ROOT/recovery['originalContract'])==recovery['restoredSha256']
source_snapshot=ROOT/layer_folder/'check-at-run.py'
contract_snapshot=ROOT/layer_folder/'layer-event-contract.json'
for p,h in layer_gate['hashes'].items():
    target=source_snapshot if p.endswith('check-studio-paint-invalidation.py') else contract_snapshot if p.endswith('N08-STUDIO-PAINT-INVALIDATION.json') else Path(p)
    assert sha(target)==h,p
    hashes[str(target.resolve())]=h
layer=bind(layer_folder/'paint-invalidation.json')
assert layer['events']==[] and len(layer['trees'])==2389
assert len(layer['geometry'])==6
layer_counts=[]
for cycle in range(3):
    rows=[l for t in layer['trees'] if t['cycle']==cycle and 0<=t['frame']<120 for l in t['layers'] if l.get('backendNodeId')==layer['documentBackendNodeId']]
    assert len({r['layerId'] for r in rows})==1
    layer_counts.append(dict(cycle=cycle,first=rows[0]['paintCount'],last=rows[-1]['paintCount'],observations=len(rows)))
gate_path=Path('artifacts/engine-functional/N08/studio-current-paint-trace/run-oagZpr/result.json')
gate=bind(gate_path);assert gate['status']=='PASS' and len(gate['cases'])==1
assert gate['failures']==gate['skips']==gate['changedInputs']==[]
verify(gate['hashes']);verify(gate['artifactHashes'])
details=gate['cases'][0]['details']
assert details['frames']==360 and details['staticPixelPairs']==6 and details['originalAssertions']==40
analysis_path=Path('artifacts/engine-product/N08/studio-observer-async-workbench-ARS1vf/paint-analysis.json')
analysis=bind(analysis_path);assert analysis['status']=='ANALYZED_DIAGNOSTIC' and len(analysis['rows'])==6;verify(analysis['hashes'])
groups=collections.Counter();diagnostic_nodes=[]
for row in analysis['rows']:
    for group in row['groups']:groups[(group['event'],group['category'])]+=group['count']
    for item in row['identities']:
        node=item['node']
        if item['event']=='Paint' and node and any('player-diagnostic-panel' in n['attributes'].get('class','').split() for n in [node,*node['ancestors']]):
            diagnostic_nodes.append(item)
assert diagnostic_nodes==[]
syntax_failure=Path('artifacts/engine-product/N08/current-paint-trace-method-grpc1aa1/process.json')
assert bind(syntax_failure)['exit']!=0
hashes[str(Path(__file__).resolve())]=sha(__file__)
out=Path(tempfile.mkdtemp(prefix='current-paint-trace-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='current-paint-trace-progress/1',status='CURRENT_TRACE_COLLECTED_MEMORY_PENDING',qualification='NOT_RUN',
    priorRejectedExperiments=prior_path.as_posix(),rejectedPanelLayer=panel_gate_path.as_posix(),
    unavailableLayerEvents=layer_gate_path.as_posix(),contractRecovery=(layer_folder/'contract-recovery.json').as_posix(),
    layerCounts=layer_counts,traceGate=gate_path.as_posix(),traceAnalysis=analysis_path.as_posix(),
    groups=[dict(event=k[0],category=k[1],count=v) for k,v in sorted(groups.items())],
    mappedDiagnosticPanelPaintEvents=0,syntaxFailure=syntax_failure.as_posix(),hashes=hashes,
    limitations=[
        'LayerTree rectangle observer failed because it received zero events, despite increasing document paint counters. No rectangle coverage claim.',
        'Distinct layer-event contract initially reused the existing trace-contract path. Original contract restored byte-for-byte; failed-run source and contract snapshots verified against its recorded hashes.',
        'Whole diagnostic-panel promotion changes twelve pixel pairs and was not adopted. Per-button and border alternatives remain rejected.',
        'Six current trace windows map recurring Paint events to the document, summary article, status bar and game canvas. Unmapped or retired nodes remain explicit; no claim that every static node was excluded from raster.',
        'First trace adapter failed syntax validation before app launch; corrected dynamic import and successful run are separately retained.',
        'No product changes, numeric retry, GC, purge, acceptance completion, installation or publication. Hearing stays deferred.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=json.loads(plan_path.read_text(encoding='utf8'))
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),'docs/development/contracts/N08-STUDIO-CURRENT-PAINT-TRACE.json']))
task['implementation']['completed'].append('当前候选普通入口六段短窗口 Paint 跟踪通过，保留 3 生命周期/360 变化帧/6 像素对照/40 断言/audio32/退出；精确后端节点身份映射到 Tick 指标卡、底部状态栏、游戏文字画布及 document，未知/已退休节点仍保留。LayerTree 区域事件观察返回零事件而失败，未替换成计数通过；整块诊断面板合成也因 12/18 像素对照失败排除，产品未改。')
previous='沿当前圆角 DrawPath 栈与 Studio 图标/诊断按钮的真实绘制失效、缓存复用路径实施修复，先证明重复分配来源，保留外观、交互和失败原子性。不要把暂停态几何关联当作重复绘制或全部内存因果；当前内存失败不变，禁止不变候选的有利重采样。'
replacement='依据当前 ARS1vf 六段实际跟踪推进 Tick 指标内容、status-bar 与游戏文字画布的失效/复用实现；静态诊断按钮只有暂停命令几何关联，不能据此作为已证实增长根因。三项改变像素的 CSS 绘制/合成方案已排除，下一步须保持原外观与失败原子性，验证具体工作量减少再运行改变后的完整原预算窗口；禁止不变候选重采样。'
task['implementation']['remaining']=[replacement if s==previous else s for s in task['implementation']['remaining']]
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'],groups=result['groups'])))
