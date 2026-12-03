"""Bind the visibility-plan trial, including failed provenance and restoration."""
import datetime, hashlib, json, pathlib, shutil, tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()
hashes, archives, substitutions = {}, {}, []
def bind(p):
    p = pathlib.Path(p).resolve(); hashes[str(p)] = sha(p); return p
for folder in ['primitive-plan-before-f2_3gd6z', 'primitive-plan-candidate-swrfkhim']:
    for p in (base / folder).rglob('*'):
        if p.is_file(): archives[sha(p)] = bind(p)
def verify(mapping):
    for p, h in mapping.items():
        if pathlib.Path(p).is_file() and sha(p) == h: bind(p)
        else:
            assert h in archives, (p, h)
            row = dict(source=p, sha256=h, snapshot=str(bind(archives[h])))
            if row not in substitutions: substitutions.append(row)
contracts = [bind(root / 'docs/development/contracts' / name) for name in
             ['N08-PRIMITIVE-VISIBILITY-PLAN.json', 'N08-PRIMITIVE-VISIBILITY-OBJ.json']]
previous = bind(root / read(contracts[0])['basis'])
restoration = read(bind(base / 'primitive-plan-candidate-swrfkhim/restoration.json'))
for row in restoration['restored']:
    assert sha(bind(row['path'])) == sha(bind(row['snapshot'])) == row['sha256']
for row in restoration['archived']: assert sha(bind(row['snapshot'])) == row['sha256']
for p in restoration['removedOwnNewFiles']: assert not (root / p).exists()
entries = [('numeric', 'N08/numeric-lane-identity/run-hFdBwX', 4),
           ('borrow', 'N08/private-numeric-matrix-borrow/run-GffPGQ', 3),
           ('frustum', 'N08/frustum-version-hit/run-wScVKf', 2),
           ('builtin-unit', 'N08/primitive-plan/run-XGVamV', 3),
           ('obj-unit', 'N08/primitive-plan/run-wCmZHD', 4),
           ('builtin-window', 'N08/primitive-plan-window/run-tYVHvw', 2),
           ('obj-window', 'N08/primitive-plan-window/run-WY1ZAK', 2),
           ('candidate-input', 'N08/input-tail-trace/run-b3E0EH', 1),
           ('control-input', 'N08/input-tail-trace/run-9H5dnk', 1)]
gates = []
for label, folder, count in entries:
    p = bind(root / 'artifacts/engine-functional' / folder / 'result.json'); g = read(p)
    assert g['status'] == 'PASS' and len(g['cases']) == count and all(c['status'] == 'PASS' for c in g['cases'])
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    verify(g['hashes']); verify(g.get('artifactHashes', {}))
    gates.append(dict(label=label, path=str(p), scope=g['scope'], cases=g['cases']))
p = bind(root / 'artifacts/r10-architecture/P68-01/run-SbvQwN/result.json'); g = read(p)
assert g['status'] == 'PASS' and len(g['cases']) == 4 and all(c['status'] == 'PASS' for c in g['cases'])
assert not g['failures'] and not g['skips'] and not g['changedInputs']
verify(g['hashes']); verify(g.get('artifactHashes', {})); gates.append(dict(label='dependencies', path=str(p), cases=g['cases']))
p = bind(root / 'artifacts/engine-functional/N08/primitive-plan-window/run-Agh4di/result.json'); failed = read(p)
assert failed['status'] == 'FAIL' and len(failed['cases']) == 2 and all(c['status'] == 'PASS' for c in failed['cases'])
assert failed['changedInputs'] and not failed['skips']
verify(failed['hashes']); verify(failed.get('artifactHashes', {}))
failedReceipt = dict(path=str(p), status=failed['status'], cases=failed['cases'], failures=failed['failures'], changedInputs=failed['changedInputs'])
w = next(g for g in gates if g['label'] == 'obj-window')['cases'][0]['details']
assert w['cameraPictureChanged'] and w['lightPictureChanged'] and w['actualPngEqual'] and w['sceneRegionsEqual'] and w['sameTickPixelChange'] and w['ownedAfterClose'] == 0
assert [r['prepared'] for r in w['frameMatrix']] == [672,161,128,672,672,672]
assert all(r['prepared'] == 672 for r in w['beforeFrameMatrix'])
windows = []
for label, folder, expected in [('candidate','input-capture-page-prepared-3xGMRq/capture-c2QvP8',110.9625), ('control','input-capture-page-prepared-18Cx72/capture-SbTj33',111.7592)]:
    folder = base / folder; raw = read(bind(folder / 'result.json'))
    assert raw['retirement'] == dict(checked=13,alive=[]) and raw['exit'] == dict(code=0,signal=None)
    assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
    parts = {}
    for name, controls in [('input-latency-analysis',5),('input-tail-stage-analysis',3),('input-gpu-timing-analysis',10)]:
        a = read(bind(folder / (name+'.json'))); verify(a['hashes']); assert len(a['negativeControls']) == controls
        parts[name] = {k:v for k,v in a.items() if k != 'hashes'}
    a = parts['input-latency-analysis']; assert a['budget'] == 'FAIL' and a['upperBoundMs']['samples'] == 120 and abs(a['upperBoundMs']['p95']-expected)<.001
    gpu = parts['input-gpu-timing-analysis']['animation']; assert gpu['queries']['created'] == gpu['queries']['deleted'] and gpu['queries']['live'] == 0
    windows.append(dict(label=label, raw=str(folder/'result.json'), analyses=parts))
assert windows[0]['analyses']['input-gpu-timing-analysis']['animation']['pending'][0]['ordinal'] == 169
assert windows[1]['analyses']['input-gpu-timing-analysis']['animation']['measuredWithoutCompletedFence'] == [157]
for p in (base / 'primitive-plan-control-T9GfNq').iterdir():
    if p.is_file(): bind(p)
for p in base.glob('primitive-plan-*.log'):
    if not p.name.endswith('-record.log'): bind(p)
bind(__file__)
out = pathlib.Path(tempfile.mkdtemp(prefix='primitive-plan-progress-',dir=base))
report = dict(identity='n08-primitive-plan-progress/1', status='NOT_ADOPTED_NO_ESTABLISHED_INPUT_BENEFIT_EXACT_BASELINE_RESTORED', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous), contracts=list(map(str,contracts)), restoration=restoration, gates=gates, retainedFailure=failedReceipt, ordinaryWindows=windows, archivedSourceSubstitutions=substitutions,
    findings=[
        'Private immutable drawable, existing owned matrix and private main/shadow projection identity reuse conservative visibility. OBJ extension additionally uses weak actual mesh-record identity and current source check; original mesh loading/budget checks remain. No GPU handle or authoritative DTO retained; 384/448B per plan stays inside original 4096-row/4MiB matrix budget.',
        'Unit controls cover immutable/private admission, mutable/forged/invalid inputs, matrix replacement, signed zero, main/shadow changes, pruning, clear, missing/replaced geometry and capacity fallback. Real Game/Scene baseline/candidate six snapshots preserve all twelve paired PNGs and picking, including same-Tick transform/tint, camera and light changes, resize/idle/device and zero resources. Actual asset-file replacement was not added to window coverage; resource identity controls are unit-level.',
        'Initial window has two passing behavior cases but FAIL due source mutation during capture; retained as failed provenance. Its pre-readonly source is archived; later frozen builtin and OBJ windows pass. Initial missing import typecheck failure was corrected before final checks; not treated as a passing run.',
        'Warm frame matrix preparation falls from 672 to128, with 544 plans, and invalidated snapshots return to672. Ordinary candidate P95=110.9625ms versus old-code control111.7592ms: both fail100ms, no established overall benefit. Sequential runs do not establish a causal regression or improvement. Candidate169queries all deleted,168measured and terminal169pending; control157measured/deleted, terminal157 without completed host fence. All120 original pixels/sequence/ledger/audio/13process retirement checks pass.',
        'Candidate sources/checks archived; two production files restored byte-for-byte; only three trial-owned scripts removed. Restored typecheck passes. Normal composition, DYNAMIC_READ, two prechecks, full validation and budgets remain.',
        'Two analysis invocations initially ran before their prerequisite files existed and failed FileNotFoundError; they were rerun sequentially after input analysis, with original checks unchanged. No capture was omitted.'
    ], next='Audit optional profiling overhead in the input collector. Measure a separately labelled ordinary build without optional GPU timer queries, native compound-cost output or per-stage trace. Retain full commit ledger, all120 actual composited pixels, same workload/budget, audio and retirement checks; never subtract observer costs or replace historical diagnostic failures. No claim of qualification from a single narrow run.', limitations=['N08-02 IMPLEMENTING; all three acceptance items NOT_RUN;20/27DONE unchanged.','User confirms no flicker; listening/admin-terminal/device deferrals retained.'], hashes=hashes)
result = out/'result.json'; result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath = root/'docs/development/ENGINE-PLAN.json'; plan = read(planpath)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json'); task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成私有静态几何矩阵/主阴影可见性计划复用试点并撤回：544项可复用，稳定帧矩阵准备672降至128，弱drawable/OBJ几何身份与投影版本失效，384/448B额外计入原4MiB预算。单元、实际Game/Scene六帧12组图像/拾取/同Tick/相机/灯光/设备/零资源通过；首次窗口因采集中源码变化保留FAIL，后续冻结窗口通过。普通120输入候选P95 110.9625ms、对照111.7592ms均FAIL100ms，整体收益未建立；候选169查询全删除但末项PENDING，对照157查询全删除但末项缺完成hostfence。生产两文件逐字节恢复，候选完整留档；下一步核对可选诊断开销，不重复静态矩阵微优化。')
task['implementation']['remaining'][0] = report['next']+' 保留无闪烁与原试听/管理员终端暂缓；三项验收NOT_RUN。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode())
print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
