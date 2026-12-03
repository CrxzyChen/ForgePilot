"""Preserve rejected visual experiments without claiming a product correction."""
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
        hashes[str(Path(path).resolve())] = expected


experiments = []
for gate, raw, geometry_failures, pixel_failures in [
    ('studio-button-border-paint/run-ZVDrTq', 'button-border-paint-Ta3b5P', 6, 18),
    ('studio-disabled-action-layer/run-jMETb8', 'disabled-action-layer-XEL7q4', 0, 4),
]:
    gate_path = Path('artifacts/engine-functional/N08')/gate/'result.json'
    raw_path = Path('artifacts/engine-product/N08')/raw/'receipt.json'
    g, r = bind(gate_path), bind(raw_path)
    assert g['status'] == r['status'] == 'FAIL'
    assert len(g['failures']) == 1 and g['skips'] == g['changedInputs'] == []
    verify(g['hashes']); verify(g['artifactHashes'])
    assert len(r['rows']) == 18
    assert sum(not row['geometryEqual'] for row in r['rows']) == geometry_failures
    assert sum(not row['rgbaEqual'] for row in r['rows']) == pixel_failures
    for row in r['rows']:
        for arm in row['arms']:
            assert arm['size'] == dict(width=round(700*row['dpi']), height=round(200*row['dpi']))
    experiments.append(dict(gate=gate_path.as_posix(), receipt=raw_path.as_posix(), status='REJECTED',
                            geometryFailures=geometry_failures, pixelFailures=pixel_failures,
                            rows=[{k:v for k,v in row.items() if k!='arms'} for row in r['rows']]))

historical = []
for gate, raw in [('run-Hbicav','button-border-paint-NJeE78'),('run-Uii95F','button-border-paint-66oGqt')]:
    path = Path('artifacts/engine-functional/N08/studio-button-border-paint')/gate/'result.json'
    assert bind(path)['status'] == 'FAIL'
    limit = Path('artifacts/engine-product/N08')/raw/'observer-limit.json'
    historical.append(dict(gate=path.as_posix(), limitation=bind(limit)))

allocation_path = Path('artifacts/engine-product/N08/studio-metric-flow-gpu-heap-L9MCLS/gpu-allocation-analysis.json')
allocation = bind(allocation_path)
assert allocation['status'] == 'ANALYZED_DIAGNOSTIC' and len(allocation['samples']) == 9
verify(allocation['hashes'])
plan_path = ROOT/'docs/development/ENGINE-PLAN.json'
plan = json.loads(plan_path.read_text(encoding='utf8'))
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
hearing = next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N06-01')
assert next(a for a in hearing['acceptance'] if a['id']=='N06-01-A2')['status']=='NOT_RUN'
response = bind(Path('artifacts/engine-product/N06/listening-xrqs_7i0/user-response.json'))
assert response['listening']=='DEFERRED_BY_USER'
hashes[str(Path(__file__).resolve())] = sha(__file__)
out = Path(tempfile.mkdtemp(prefix='paint-experiment-progress-', dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result = dict(identity='studio-paint-experiment-progress/1',status='EXPERIMENTS_REJECTED_PRODUCT_UNCHANGED',
              qualification='NOT_RUN', experiments=experiments, historicalFailures=historical,
              allocatorAnalysis=allocation_path.as_posix(), hashes=hashes,
              limitations=[
                  'Border-to-shadow substitution changes all eighteen pixel comparisons and six 150% geometry comparisons.',
                  'Per-disabled-button compositor promotion changes four pixel comparisons. Neither experiment was adopted.',
                  'Physical PNG dimensions were explicitly validated in the final two experiments. Earlier observer failures and unverified physical DPI coverage remain preserved.',
                  'Allocator hierarchy and shared-image views overlap and cannot be summed or equated to Windows private commit.',
                  'Current oqonewji numeric failure remains unchanged. Hearing remains owner-deferred; no installation or publication.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix()]))
note='完成两项保留原外观的绘制候选排除：边框改内阴影在 18/18 像素对照失败、150% 下 6/6 几何对照失败；禁用按钮独立合成层在 4/18 像素对照失败，均未修改产品。最终对照核验真实 PNG 物理尺寸，早期 DPI 未核实与截图超时失败完整保留。当前 9 份 GPU 堆的普通分配器视图已分离分析，不将重叠层级求和或等同 OS 私有提交。'
if note not in task['implementation']['completed']:
    task['implementation']['completed'].append(note)
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'])))
