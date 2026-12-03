"""Preserve the rejected default-MSAA experiment and exact production restoration."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract = root / 'docs/development/contracts/N08-FINAL-SAMPLE-REUSE.json'
spec = read(contract)
restoration_path = base / 'final-sample-restoration.json'
restoration = read(restoration_path)
assert restoration['status'] == 'RESTORED_EXACT_BEFORE_PRODUCTION'
assert sha(restoration['source']) == sha(restoration['snapshot']) == restoration['restoredSha256'] == restoration['beforeSha256']
snapshots = list(spec['sources']) + [dict(path=restoration['source'], snapshot=restoration['candidate'], sha256=restoration['candidateSha256'])]
failed_wrapper = base / 'check-final-sample-window-before-quote-fix.mjs'
snapshots.append(dict(path='scripts/engine-product/check-final-sample-window.mjs', snapshot=str(failed_wrapper), sha256=sha(failed_wrapper)))
hashes, substitutions = {}, []


def bind(path, expected=None):
    path = pathlib.Path(path).resolve()
    actual = sha(path)
    if expected is not None and actual != expected:
        row = next((s for s in snapshots if pathlib.Path(s['path']).resolve() == path and s['sha256'] == expected), None)
        assert row, path
        substitutions.append(dict(source=str(path), snapshot=row['snapshot'], sha256=expected))
        path = pathlib.Path(row['snapshot']).resolve()
        actual = sha(path)
    assert expected is None or actual == expected, path
    hashes[str(path)] = actual
    return path


def gate(path, count, scope):
    path = bind(path)
    r = read(path)
    assert r['status'] == 'PASS' and len(r['cases']) == count and all(c['status'] == 'PASS' for c in r['cases'])
    assert not r['failures'] and not r['skips'] and not r['changedInputs']
    for p, h in {**r['hashes'], **r.get('artifactHashes', {})}.items():
        bind(p, h)
    return dict(path=str(path), status=r['status'], cases=r['cases'], scope=scope)


gates = []
for path, count, scope in [
    ('artifacts/engine-functional/N08/final-sample-window/run-WlczsH/result.json', 2, 'REJECTED_CANDIDATE_WHOLE_WINDOW_PIXELS_AND_LIFECYCLE'),
    ('artifacts/engine-functional/N08/final-sample-composite/run-18ZrnS/result.json', 1, 'REJECTED_CANDIDATE_DEFAULT_SAMPLE_EQUIVALENCE'),
    ('artifacts/r10-architecture/P68-01/run-ebw7Of/result.json', 4, 'REJECTED_CANDIDATE_ARCHITECTURE'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-8726Ov/result.json', 1, 'REJECTED_CANDIDATE_FIRST_INPUT_COLLECTION_BUDGET_FAIL'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-dZN2B1/result.json', 1, 'EXACT_BEFORE_CONTROL_MATCHES_RESTORED_PRODUCTION'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-ynzOgQ/result.json', 1, 'REJECTED_CANDIDATE_REPEAT_INPUT_COLLECTION_BUDGET_FAIL'),
]:
    gates.append(gate(path, count, scope))
quality = gates[0]['cases'][0]['details']
assert quality['actualPngEqual'] and quality['pointerEqual'] and quality['devicePngEqual'] and quality['ownedAfterClose'] == 0
assert quality['asyncProbe']['unchangedComposedFrames'] == 2 and not quality['asyncProbe']['errors']
for b, c, s in zip(quality['contexts']['before'],quality['contexts']['current'],quality['contexts']['scene']):
    assert b['attributes']['antialias'] is True and b['defaultSamples'] == b['compositeSamples'] == 4
    assert c['attributes']['antialias'] is s['attributes']['antialias'] is False
    assert c['defaultSamples'] == s['defaultSamples'] == 0 and c['compositeSamples'] == s['compositeSamples'] == 4
composite = gates[1]['cases'][0]['details']
assert composite['comparisons'] == 144 and composite['pairedComparisons'] == 36 and len(composite['contexts']) == 6 and composite['ownedAfterDispose'] == 0
for folder in ['studio-engine-profile-prepared-HUrx3g','input-composed-marker-prepared-jQXFPh','input-capture-page-prepared-RbHbAh','final-sample-control-yd7csanf']:
    p = bind(base / folder / 'prepared.json')
    r = read(p)
    assert r['profile']['objects'] == 1198 and not r['installed'] and not r['activeClientReplaced']
    for key in ['sourceHashes','artifactHashes','projectHashes']:
        for source, h in r[key].items():
            bind(source, h)
inputs = []
for folder, scope, aa in [('input-capture-page-prepared-RbHbAh/capture-zgy2As','CANDIDATE_FIRST',False),('final-sample-control-yd7csanf/capture-y2ymFc','EXACT_BEFORE_CONTROL',True),('input-capture-page-prepared-RbHbAh/capture-2k09D8','CANDIDATE_REPEAT',False)]:
    p = bind(base / folder / 'input-latency-analysis.json')
    r = read(p)
    assert r['status'] == 'COLLECTION_VALIDATED' and r['budget'] == 'FAIL' and r['upperBoundMs']['samples'] == 120 and len(r['negativeControls']) == 5
    for source, h in r['hashes'].items():
        bind(source, h)
    raw = read(bind(base / folder / 'result.json'))
    assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
    assert raw['webglContext']['antialias'] is aa and raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
    inputs.append(dict(scope=scope,analysis={k:v for k,v in r.items() if k != 'hashes'}))
p95 = [v['analysis']['upperBoundMs']['p95'] for v in inputs]
assert not all(p95[i] <= p95[1]-5 for i in [0,2])
checks = read(bind(base / 'final-sample-checks.json'))
assert checks == dict(types=0, lint=0, guard=0)
# Reuse full prior current-source evidence only after every binding is verified.
previous_path = bind(spec['baseline'])
previous = read(previous_path)
assert previous['status'] == 'ORDINARY_WARM_SIGNATURE_REUSE_DELIVERED_INPUT_STILL_OVER_BUDGET'
for p, h in previous['hashes'].items():
    bind(p, h)
assert previous['work']['warmChecks'] == dict(before=3,current=2,scene=2)
assert previous['sustained']['measurement']['commits'] == 5767 and previous['sustained']['measurement']['drawCallbacks'] == 4200
assert previous['sustained']['retirement'] == dict(checked=13,alive=[])
assert read(base / 'alpha-location-checks.json') == dict(types=0,lint=0,guard=0)
for p in [contract,restoration_path,pathlib.Path(__file__),'scripts/engine-product/check-final-sample-window.mjs','scripts/engine-product/check-final-sample-composite.mjs']:
    bind(p)
for row in snapshots:
    bind(row['snapshot'],row['sha256'])
for p in base.glob('final-sample-*.log'):
    if p.name != 'final-sample-progress.log':
        bind(p)
for pattern in ['final-sample-window-adapter-*','final-sample-composite-adapter-*']:
    for folder in base.glob(pattern):
        for p in folder.iterdir():
            if p.is_file():
                bind(p)
assert 'SyntaxError: missing ) after argument list' in (base/'final-sample-window.log').read_text(encoding='utf8')
record = dict(
    identity='n08-final-sample-progress/1',status='DEFAULT_MSAA_EXPERIMENT_REJECTED_PRODUCTION_RESTORED',qualification='NOT_RUN',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),contract=str(contract),previous=str(previous_path),gates=gates,
    quality=quality,composite=composite,inputs=inputs,checks=checks,restoration=restoration,
    reusedCurrentEvidence=dict(source=str(previous_path),verifiedBindings=len(previous['hashes']),work=previous['work'],sustained=previous['sustained'],checks=previous['checks']),
    findings=[
        'The async context experiment removed default-buffer4xMSAA only; actual offscreen scene targets retained4samples. Complete frozen/current Game/Scene PNGs,pointer,5200msidle,resize/device recovery,pending composed picture andzeroGPUownership pass. Six real contexts preserve144 original composition comparisons and36true/false default-AA exact pixel pairs,including alpha/flip/resize.',
        'Quality equivalence does not establish latency improvement. Ordinary candidate P95115.9477ms,exact-beforecontrol101.2174ms,candidaterepeat109.3764ms all fail100ms. Both candidates fail the predeclared5ms improvement requirement. The changed context request is rejected and restoredbyte-forbyte; no retained antialias change or relaxed quality tolerance.',
        'All360 inputs,pixels,ledger,audio,5negativecontrols perrun andnormal13processretirement pass. Initial generated observer script had a quoting SyntaxError beforelaunch; originalscript/log retained andquoted accessor repaired. No original runtime/quality assertion relaxed.',
        'Restored production exactly matches precedingalpha-uniform-location revision. Its all10168 bindings includingactualwarm3to2checks,Game/Scene/lifecycle,types/lint/guard and4200callback/5767commit sustained window reverify. No additional rejected-candidate sustained run is claimed. Current matching control remains101.2174msFAIL.',
        'User-confirmed synchronized preserved-context presentation andRAF-only publication remain. Noinstallation,publication,activeclientrestart or SDK/protocol change.',
    ],
    next='Continue from restored alpha-location production. Eliminating defaultMSAA is now a measured rejected approach; do not retry without a distinct cause. Original static-instance identity preparation and visibility shortcuts also already have rejected evidence. Input and complete-frame qualification remain unfinished; keep observed CPU,driver,GPU andcompositor boundaries separate rather than expecting one small work reduction toprove100ms.',
    limitations=['N08-02 remainsIMPLEMENTING andallacceptanceNOT_RUN. No change to20/27accepted tasks.','N06 listening andN08-01 privilegedWindowsheap remain deferred.'],
    sourceSubstitutions=substitutions,hashes=hashes,
)
out = pathlib.Path(tempfile.mkdtemp(prefix='final-sample-progress-',dir=base))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('final-sample-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out.parent/'ENGINE-PLAN.before.json')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('评估并撤回默认缓冲重复MSAA：候选默认4→0采样，场景离屏仍4采样；Game/Scene完整PNG、输入、静止/尺寸/设备/待完成画面/回收一致，6真实上下文144原比较及36组alpha/翻转/尺寸采样对照通过。但普通输入候选115.9477/109.3764ms、相邻原构建101.2174ms均FAIL100ms，未达到预设双轮领先5ms条件，已逐字节恢复生产默认AA设置，保留上一轮uniform复用。全部360输入及13回收保留；首诊断字符串语法失败存档。恢复后上一轮10168证据绑定重核，复用匹配源码的5767提交/4200回调及生命周期证据，未为拒绝候选追加持续资格或推进验收。')
task['implementation']['remaining'][0] = '从已恢复的alpha-uniform生产版本继续解决输入/完整帧预算；匹配原路径相邻对照101.2174ms仍FAIL100ms。默认MSAA移除虽逐像素等价但两轮无收益已撤回；无新原因不重复。静态实例私有准备/可见性捷径也有否决证据；继续依据完整关键路径分离CPU准备、驱动、GPU与合成，不据小幅工作量下降宣称预算通过。全预设/重复/完整帧/设备资格及既有暂缓仍待完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes),gates=len(gates),p95=p95,status=record['status'])))
