"""Bind current native allocation evidence and the real Windows privilege failure."""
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


def verify(bindings):
    for path, expected in bindings.items():
        assert sha(path) == expected, path
        hashes[path] = expected


folder = ROOT/'artifacts/engine-product/N08/studio-canvas-pool-gpu-heap-FlQlFB'
receipt = bind(folder/'result.json')
heap = bind(folder/'native-heap-analysis.json')
allocators = bind(folder/'gpu-allocation-analysis.json')
assert receipt['status'] == 'COLLECTED_DIAGNOSTIC' and receipt['workloadStatus'] == 'PASS'
assert receipt['completedCycles'] == 39 and receipt['exit'] == 0 and not receipt['timedOut']
assert receipt['changedInputs'] == [] and not receipt.get('heapFailure')
assert receipt['heapOptions'] == dict(mode='gpu', samplingRate=262144, stackMode='native-with-thread-names')
assert len(receipt['heapCoverage']) == 9 and all(r['allocationRows'] > 0 for r in receipt['heapCoverage'])
assert heap['status'] == allocators['status'] == 'ANALYZED_DIAGNOSTIC'
assert heap['requestedAddresses'] == heap['resolvedAddresses'] == 452
assert len(heap['samples']) == len(allocators['samples']) == 9
verify(heap['hashes'])
verify(allocators['hashes'])
actor = bind(folder/'workbench-result.json')
assert actor['status'] == 'PASS' and actor['cycles'] == 39
assert actor['errors'] == actor['consoleErrors'] == [] and actor['cases'][0]['frames'] == 4680
method = bind(folder/'method.json')
assert method['assertions'] == 40
frames = heap['frames']
comparisons = []
for dpi in [1, 1.5, 2]:
    selected = [s for s in heap['samples'] if s['dpi'] == dpi]
    assert len(selected) == 3
    change = next(c for c in heap['comparisons'] if c['dpi'] == dpi and c['fromCycle'] == selected[0]['cycle'] and c['toCycle'] == selected[-1]['cycle'])
    native = next(c for c in allocators['comparisons'] if c['dpi'] == dpi and c['role'] == 'GPU')
    values = {c['name']: c['sizeDeltaBytes'] for c in native['changes'] if c['name'] in ['malloc', 'malloc/win_heap', 'gpu/shared_images', 'skia/gpu_resources']}
    assert len(values) == 4 and all(v is not None for v in values.values())
    rounded = sum(c['delta'] for c in change['changes'] if any('SkPathData::RRect' in frames[k]['name'] for k in c['stack']))
    comparisons.append(dict(dpi=dpi, cycles=[s['cycle'] for s in selected], estimatedLiveBytes=[s['estimatedLiveBytes'] for s in selected], estimatedLiveDeltaBytes=change['afterBytes']-change['beforeBytes'], estimatedRoundedPathDeltaBytes=rounded, independentAllocatorDeltas=values, observedGpuBoundaryPrivateMiB=native['privateBoundaryMiB']))
resources = []
for sample in allocators['samples']:
    tiles = sample['tileAccounting']
    assert tiles is not None and tiles['count'] == tiles['mapped'] and not tiles['unmapped']
    assert tiles['bytes']['size'] <= 128*1024*1024
    resources.append(dict(cycle=sample['cycle'], dpi=sample['dpi'], compositorTileBytes=tiles['bytes'], tileCount=tiles['count'], gpuImageCount=sample['gpuImageCount']))
preflight_dir = ROOT/'artifacts/engine-product/N08/windows-heap-observer-98p62fa1'
preflight = bind(preflight_dir/'result.json')
assert preflight['status'] == 'INCOMPLETE' and preflight['helper']['retired']
assert len(preflight['commands']) == 1
failed = preflight['commands'][0]
assert failed['exit'] == 0xd0000061 and 'A required privilege is not held by the client.' in failed['stderr']
assert '-pid' in failed['args'] and str(preflight['helper']['pid']) in failed['args']
original_check = ROOT/'scripts/engine-product/check-studio-windows-heap-observer.py'
snapshot = preflight_dir/'check-at-run.py'
assert sha(snapshot) == preflight['hashes'][str(original_check)]
for path, expected in preflight['hashes'].items():
    checked = snapshot if Path(path) == original_check else Path(path)
    assert sha(checked) == expected
    hashes[str(checked)] = expected
hashes[str(original_check)] = sha(original_check)
hashes[str(Path(__file__).resolve())] = sha(__file__)
out = Path(tempfile.mkdtemp(prefix='canvas-pool-heap-progress-', dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='canvas-pool-heap-progress/1', status='CURRENT_NATIVE_HEAP_ANALYZED_WINDOWS_STACKS_UNAVAILABLE', qualification='NOT_RUN', receipt=str(folder/'result.json'), heap=str(folder/'native-heap-analysis.json'), allocators=str(folder/'gpu-allocation-analysis.json'), comparisons=comparisons, resources=resources, windowsHeapPreflight=dict(receipt=str(preflight_dir/'result.json'), rawStatus=preflight['status'], classifiedStatus='UNAVAILABLE_REQUIRED_PRIVILEGE', errorCode='0xd0000061', childRetired=True, traceStarted=False, retry='NOT_RUN'), hashes=hashes, limitations=[
    'The complete 39-lifetime/4680-frame diagnostic and nine populated heaps passed collection; every one of 452 Electron addresses resolved. This is not memory qualification.',
    'Sampled native deltas are +1.25/-4.25/+1.75 MiB at DPI1/1.5/2. Rounded-path estimates grow +0.5 MiB at each DPI. Sampling starts after startup and includes observer allocations; it does not account for the unprofiled failed GPU private endpoint.',
    'Ordinary malloc grows 9.88-13.68 MiB; its overlapping win_heap view grows 5.03-5.40 MiB. Do not add overlapping provider views or treat adjacent boundary samples as an atomic decomposition.',
    'All observed tile pools remain within 128 MiB with constant same-DPI active working sets and fully mapped shared-image aliases. This alone is not proof of total GPU stability or actual driver release.',
    'PID-specific Windows heap setup failed with STATUS_PRIVILEGE_NOT_HELD. No WPR trace started, no elevation/IFEO/install change was attempted, and only the owned helper was retired. The original INCOMPLETE receipt/source are preserved; classification was corrected without retrying.',
    'No product change, numeric retry, force-GC/purge or lowered acceptance budget. N06-01-A2 remains owner-deferred. An administrator environment is needed for this specific Windows stack-observation path, not automatically for every remaining development task.'
])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = ROOT/'docs/development/ENGINE-PLAN.json'
plan = json.loads(plan_path.read_text(encoding='utf8'))
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-01')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'] = list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix()]))
remaining = '当前空画布池 FlQlFB 已完成 39 生命周期/4680 帧及九份 GPU 原生堆诊断，452/452 Electron 地址解析；同 DPI 采样存活量变化 +1.25/-4.25/+1.75 MiB，圆角路径估算各 +0.5 MiB，不足以解释未插桩失败窗的 GPU 私有提交增长。普通 malloc 增长约 9.88–13.68 MiB，其中重叠 Windows 堆视图约 +5.03–5.40 MiB；九个合成资源池仍在 128 MiB 内且同 DPI 在用量稳定。限定自行启动进程的 Windows 堆快照预检实际被 0xd0000061（缺少特权）拒绝，未启动追踪，保留原始失败与源码快照；该分配栈定位路径需要管理员执行环境，不能据诊断通过完成 N08-01，也不重复不变数值矩阵。'
if remaining not in task['implementation']['remaining']:
    task['implementation']['remaining'].append(remaining)
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], comparisons=comparisons), ensure_ascii=False))
