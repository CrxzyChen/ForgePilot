"""Bind ordinary actor/group admission reuse and keep failed latency qualification explicit."""
import datetime
import hashlib
import json
import pathlib
import re
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
hashes = {}


def sha(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def bind(p):
    p = pathlib.Path(p).resolve()
    hashes[str(p)] = sha(p)
    return p


previous = bind(base / 'output-cost-finite-sum-progress-g8utcp9q/result.json')
windows = []
for label, folder in [
    ('previous-finite-sum-standard', 'input-capture-page-prepared-yCFxYh/capture-Q78gTy'),
    ('palette-admission-standard', 'input-capture-page-prepared-fmBq4x/capture-fSXDwQ'),
    ('palette-admission-all120-trace', 'input-capture-page-prepared-fmBq4x/capture-V7e5I8'),
]:
    raw_path = bind(base / folder / 'result.json')
    analysis_path = bind(raw_path.parent / 'input-latency-analysis.json')
    raw, analysis = read(raw_path), read(analysis_path)
    assert raw['status'] == 'PASS' and analysis['status'] == 'COLLECTION_VALIDATED'
    assert analysis['upperBoundMs']['samples'] == 120 and len(analysis['negativeControls']) == 5
    assert raw['retirement'] == {'checked': 13, 'alive': []}
    assert raw['webglContext']['desynchronized'] is False
    assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    for p, expected in analysis['hashes'].items():
        assert sha(p) == expected, p
        bind(p)
    trace = raw['presentationInputTrace']
    assert trace['overflow'] == 0
    row = dict(label=label, raw=str(raw_path), analysis=str(analysis_path),
        upperBoundMs=analysis['upperBoundMs'], budget=analysis['budget'],
        warmup=analysis['warmup'], commits=analysis['commits'],
        traceRows=len(trace['rows']), mainDrawWaits=sum(r[0] == 15 for r in trace['rows']))
    stage_path = raw_path.parent / 'input-tail-stage-analysis.json'
    if stage_path.exists():
        stage = read(bind(stage_path))
        assert stage['status'] == 'ALL120_STAGES_VALIDATED' and len(stage['negativeControls']) == 3
        for p, expected in stage['hashes'].items():
            assert sha(p) == expected, p
            bind(p)
        row['stages'] = stage['stages']
    windows.append(row)

gates = []
for name in ['palette-admission-project-refresh.log', 'palette-admission-original-refreshed.log',
    'palette-admission-unit.log', 'palette-admission-gpu.log',
    'palette-admission-original-gpu.log', 'palette-admission-input.log', 'palette-admission-tail.log']:
    log = bind(base / name)
    matches = re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+', log.read_text(encoding='utf8'))
    assert len(matches) == 1, name
    path = bind(pathlib.Path(matches[0]) / 'result.json'); gate = read(path)
    assert gate['status'] == 'PASS' and not gate['skips'] and not gate['changedInputs'] and not gate['failures']
    assert all(c['status'] == 'PASS' for c in gate['cases'])
    for p, expected in gate['artifactHashes'].items():
        assert sha(p) == expected, p
        bind(p)
    gates.append(dict(log=name, path=str(path), scope=gate['scope'], cases=gate['cases'], skips=0))
unit = next(g for g in gates if g['log'] == 'palette-admission-unit.log')['cases']
assert len(unit) == 5
work = unit[0]['details']['before']
assert [work[k] for k in ['copies', 'reused', 'validated', 'encoded']] == [32, 96, 32, 32]
timing = unit[-1]['details']
assert timing['current']['p50'] < timing['original']['p50']
gpu = next(g for g in gates if g['log'] == 'palette-admission-gpu.log')['cases'][0]['details']
assert gpu['paletteAdmissionWork'] == {'owned': 384, 'raw': 0, 'validated': 96, 'encoded': 96}
assert gpu['actualPngEqual'] and gpu['devicePngEqual'] and gpu['pointerEqual']
assert gpu['ownedAfterClose'] == gpu['asyncProbe']['ownedSyncs'] == gpu['asyncProbe']['blockingWaits'] == 0
assert gpu['asyncProbe']['fences'] == gpu['asyncProbe']['deleted'] == 23
original_gpu = next(g for g in gates if g['log'] == 'palette-admission-original-gpu.log')['cases'][0]['details']
assert len(original_gpu['cases']) == 10 and original_gpu['fullOutputValidation'] and original_gpu['ownedAfterClose'] == 0

contract = bind(root / 'docs/development/contracts/N08-PALETTE-ADMISSION.json')
spec = read(contract)
for row in spec['sources']:
    assert sha(row['snapshot']) == row['sha256']
    bind(row['snapshot'])
for p in base.glob('palette-admission-*.log'):
    bind(p)
for name in ['check-palette-admission.mjs', 'check-palette-admission-original.mjs', 'check-palette-admission-gpu.mjs']:
    bind(root / 'scripts/engine-product' / name)
bind(__file__)
out = pathlib.Path(tempfile.mkdtemp(prefix='palette-admission-progress-', dir=base))
sources = []
for path in [r['path'] for r in spec['sources']] + [str(root / 'studio/electron/renderer/selected-skin-palette-admission.ts')]:
    p = bind(path); snapshot = out / p.name; shutil.copyfile(p, snapshot); bind(snapshot)
    sources.append(dict(path=str(p), snapshot=str(snapshot), sha256=sha(p)))
report = dict(identity='n08-palette-admission-progress/1', status='ORDINARY_PALETTE_ADMISSION_REUSE_IMPLEMENTED_INPUT_QUALIFICATION_INCOMPLETE',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous),
    productionSources=sources, windows=windows, gates=gates,
    isolatedPairedCpu={k: v for k, v in timing.items() if k != 'samples'},
    findings=[
        'One model-plan batch shares a copied private palette per owned frame/actor/compatible skin group. Original packedPalette still returns independent mutable copies. Only copies escape opaque admission; raw Uint8Array callers are fully revalidated and encoded on each call.',
        'Batch mapping clears on success/failure before GPU acquisition; tokens retain only copied bytes/key/counters. Hard4096rows and16MiB conservative charge, with no cross-frame cache. Different frame/actor/resource-plan/incompatible-group identities remain separate.',
        '128actualparts use32copies,32finite/affine admissions and32keys. CPU paired30batchsamples median0.445075to0.1467625ms; this is local CPU work evidence only.',
        'Actual EngineViewport uses384opaque requests with96admissions/keys. Original full PNG, pointer, Scene picking,5200msidle,resize/device recovery and23fence retirement pass; default async-pool10checks preserve actualnormal/multichunk complete output validation.',
        'Original numeric palette gate first refused stale compiler fixture. Refreshed actual six-case compiler/runtime evidence, then ran all original three palette cases unchanged with the new fixture identity. Preserved stale-fixture failure log.',
        'Initial typecheck caught the synchronous raw-palette type union; explicit raw-only guard fixed it. Existing unbound-method lint issues resolved by type-only this:void annotations; final type/lint checks pass and logs retained.',
        'Ordinary120inputP95=140.6941ms; full120traced window=120.0106ms. BothFAIL100ms; no stable input improvement claimed from microbenchmark or window differences.',
        'All120trace11206rows: inputToStoreP95=35.2ms,storeToFrameP95=0.3ms,frameToDrawP95=47.5ms. There are430main-completion pending events. Quantiles are not additive; counts are not elapsed durations.',
    ],
    next='Evaluate bounded GPU preparation overlap: one prior main draw plus one animation candidate, with main publication still gated on prior main completion and complete candidate validation. Existing rejected CPU-overlap experiment waited before controller GPU submission, so it did not test this placement. Freeze before implementation; preserve original main-fence ownership, timeout/device/cancel/idle and full-pixel gates, then measure ordinary input.',
    limitations=['N08-02 acceptance remains NOT_RUN;100msinput and full-frame qualification incomplete.',
        'Normal composition and owner-confirmed no-flicker observation remain. Listening and administrator heap privilege deferrals remain.'], hashes=hashes)
result = out / 'result.json'
result.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'; plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('palette-admission-progress-' in p for p in task['evidence']), 'Already recorded'
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('将单次呈现事务内同角色/兼容骨骼组palette的私有副本、有限/仿射校验和精确字节key共享接入普通视口：128部件降为32次，实际GPU路径384请求仅96次校验/编码。外部副本可变性、跨帧/角色/不兼容组隔离、4096行/16MiB上限和清理通过；新旧完整PNG、输入、Scene拾取、5200ms静止后恢复、设备与23栅栏零残留通过，原GPU10项完整输出校验保留。配对局部CPU中位0.445075→0.1467625ms；普通120输入P95=140.6941ms、全120追踪=120.0106ms均FAIL。全量11206行诊断确认store到frameP95仅0.3ms，frame到drawP95=47.5ms且430次主画面完成待定；未据局部减负推进资格。过期夹具、初始类型和lint失败及修正均留档。')
task['implementation']['remaining'][0] = '继续缩短普通入口帧到绘制等待并完成资格。当前palette共享已集成；120输入P95=140.6941ms，全120追踪120.0106ms，100ms预算均FAIL。全量分段store→frameP95=0.3ms、frame→drawP95=47.5ms，下一步验证“最多上一主画面+一个动画候选”的有界GPU准备重叠，主画面发布仍等上一主画面完成并完整校验候选；区别于已撤回的仅CPU准备重叠。保持正常合成、完整快照、非阻塞GPU/生命周期和原预算，不扣观测耗时、不挑历史最低值。整帧、跨档位/DPI及内存/设备暂缓继续保留。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), files=len(hashes), gates=len(gates), windows=len(windows), inputBudget='FAIL')))
