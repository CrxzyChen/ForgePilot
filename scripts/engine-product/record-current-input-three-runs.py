"""Record all three ordinary windows, separate CPU diagnostics and actual failures."""
import datetime, hashlib, json, pathlib, shutil, tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
hashes = {}
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))

def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    with p.open('rb') as f:
        actual = hashlib.file_digest(f, 'sha256').hexdigest()
    assert expected is None or actual == expected, str(p)
    hashes[str(p)] = actual
    return p

def verify(rows):
    for p, h in rows.items():
        bind(p, h)

contract = bind(root / 'docs/development/contracts/N08-CURRENT-INPUT-THREE-RUNS.json')
spec = read(contract)
bind(root / spec['source']['path'], spec['source']['sha256'])
previous = bind(base / 'certificate-layout-progress-2j4aehoi/result.json')
entries = [
    ('ordinary-1', 'input-diagnostics-off/run-3bjisn', 'DTn9s7', 99.3363),
    ('ordinary-2', 'input-diagnostics-off/run-j2d1mW', 'CJjCU6', 111.1265),
    ('ordinary-3', 'input-diagnostics-off/run-OkJQOP', 'o3powd', 99.9049),
    ('cpu-invalid-interval', 'input-minimal-cpu/run-Fwdw0T', 'TCsaRa', 130.3734),
    ('cpu-retry', 'input-minimal-cpu/run-FZeuRb', 'qiXtag', 127.0303),
]
windows, gates = [], []
for label, gatefolder, rawfolder, expected in entries:
    gatepath = bind(root / 'artifacts/engine-functional/N08' / gatefolder / 'result.json')
    gate = read(gatepath)
    assert gate['status'] == 'PASS' and len(gate['cases']) == 1
    assert gate['cases'][0]['status'] == 'PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    verify(gate['hashes']); verify(gate['artifactHashes'])
    folder = base / 'input-capture-page-prepared-dDLsW1' / ('capture-' + rawfolder)
    rawpath = bind(folder / 'result.json'); raw = read(rawpath)
    analysis = read(bind(folder / 'input-latency-analysis.json')); verify(analysis['hashes'])
    assert analysis['upperBoundMs']['samples'] == 120 and len(analysis['negativeControls']) == 5
    assert abs(analysis['upperBoundMs']['p95'] - expected) < 1e-6
    assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
    assert raw['optionalDiagnostics'] == dict(fence='undefined', gpu='undefined', schedule='undefined', drawControl='undefined')
    assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
    gates.append(dict(label=label, path=str(gatepath), scope=gate['scope'], cases=len(gate['cases'])))
    windows.append(dict(label=label, raw=str(rawpath), analysis={k:v for k,v in analysis.items() if k != 'hashes'}))
assert [w['analysis']['budget'] for w in windows[:3]] == ['PASS', 'FAIL', 'PASS']

badfolder = base / 'input-capture-page-prepared-dDLsW1/capture-TCsaRa'
rejection = read(bind(badfolder / 'cpu-attribution-rejected.json'))
bad = read(bind(badfolder / 'input-renderer-cpu.json', rejection['sha256']))
assert [(i, d) for i,d in enumerate(bad['timeDeltas']) if d < 0] == [(5534, -4)]
for p in (root / 'artifacts/engine-product/N08/current-input-renderer-analysis-Xt9DfN').iterdir():
    if p.is_file(): bind(p)
cpufolder = base / 'input-capture-page-prepared-dDLsW1/capture-qiXtag'
cpu = read(bind(cpufolder / 'renderer-cpu-analysis.json')); verify(cpu['bindings'])
assert cpu['samples'] == 11163 and cpu['recordedDurationMs'] == 15683.96
assert sum(r['samples'] for r in cpu['nodes']) == cpu['samples']
assert abs(sum(r['selfUs'] for r in cpu['nodes']) / 1000 - cpu['sampledMs']) < 1e-6

failedgate = read(bind(root / 'artifacts/engine-functional/N08/input-diagnostics-off/run-hTgAyU/result.json'))
assert failedgate['status'] == 'FAIL' and len(failedgate['failures']) == 1
verify(failedgate['hashes']); verify(failedgate['artifactHashes'])
failedfolder = base / 'input-capture-page-prepared-yZsoSO/capture-1bLmCe'
failed = read(bind(failedfolder / 'result.json'))
assert failed['cleanupExit'] == dict(code=0, signal=None)
assert read(bind(failedfolder / 'retirement-check.json'))['alive'] == []
for p in base.glob('current-input-three-runs*.log'): bind(p)
bind(__file__)

report = dict(identity='n08-current-input-three-runs-progress/1',
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              status='ORDINARY_REPETITION_UNSTABLE_INPUT_BUDGET_NOT_QUALIFIED',
              previous=str(previous), contract=str(contract), gates=gates, windows=windows,
              preparationFailure=failedgate['failures'], cpuRejected=rejection,
              cpu=dict(samples=cpu['samples'], recordedDurationMs=cpu['recordedDurationMs'],
                       owners=cpu['owners'], hotNodes=cpu['nodes'][:40], limitation=cpu['limitation']),
              findings=[
                  'Current production code, current verified Player endpoint binary, full ordinary Studio build, unchanged1198object mixed fixture,600warmup and120inputs each. Sequential runs without concurrent build or analysis. P95:99.3363PASS,111.1265FAIL,99.9049PASS against100ms. Do not pool away the failing run or claim stable qualification.',
                  'All360 ordinary inputs pass exact pixel/order checks; three full ledgers and13owner retirement checks per window, audio closure and5negative controls per window pass. No-flicker context settings retained. Scope is composed capturePage PNG upper bound, not physical display or whole-frame qualification.',
                  'First preparation omitted the marker adapter and was rejected before inputs. Original failed gate and normal cleanup retained; corrected preparation reuses unchanged marker builder. It is not a successful sample or hidden skip.',
                  'First CPU diagnostic collected12304samples but contained a negative-4us interval at5534; original analysis rejected it. Raw intervals remain untouched. One independent retry passes11163samples/15683.96ms source-map attribution. Diagnostic inputP95130.3734/127.0303 are not ordinary qualification samples.',
                  'Current source-bound CPU self weights: numeric cache771.647ms, runtime publication665.732ms, publication receiver546.733ms, main draw state520.048ms across15.684s; GC697.318ms. These are sampled weights, not exact costs or a unique latency cause. Do not remove validation or repeat rejected scheduling/certificate variants on that evidence alone.',
              ], next='N08-02 remains IMPLEMENTING. Stable input qualification still fails. Use the current source-bound profile to identify a distinct recurring admission/publication or numeric cache cost; preserve immutable ownership, complete validation and generation/lifetime invalidation. Freeze a concrete behavioral change before implementation, then verify ordinary input and lifecycle. Do not repeat prior certificate/copy/overlap/static-matrix experiments without new causal evidence. Remaining preset/DPI/frame/physical-display/long-run acceptance is unchanged.', hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='current-input-three-runs-progress-', dir=base))
result = out / 'result.json'; result.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
planpath = root / 'docs/development/ENGINE-PLAN.json'; plan = read(planpath)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
shutil.copyfile(planpath, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('当前生产普通输入连续三轮各120次：P95 99.3363/111.1265/99.9049ms，预算PASS/FAIL/PASS，不能宣称稳定达标。360输入像素与顺序、每轮完整提交账本/13进程回收/音频关闭/5负控通过。首次准备遗漏反馈标记被拦截并保留失败与正常清理。CPU首次采样负4us间隔被拒绝不修剪，独立重采11163样本/15.684秒归因通过；采样窗口延迟不作为普通资格。当前热点指向数值缓存和发布准入，未据采样权重跳过校验或改动生产机制。')
task['implementation']['remaining'][0] = report['next']
planpath.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), hashes=len(hashes), ordinaryRuns=3, ordinaryInputs=360, budget='UNSTABLE')))
