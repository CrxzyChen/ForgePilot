"""Record real ordinary shadow borrowing without promoting performance acceptance."""
import concurrent.futures
import functools
import hashlib
import json
import os
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
key = lambda p: os.path.normcase(os.path.abspath(p))


@functools.lru_cache(maxsize=None)
def digest(path):
    with open(path, 'rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


sha = lambda p: digest(key(p))
hashes = {}
before_path = 'artifacts/engine-product/N08/shadow-matrix-borrow-before-jf9r0fkw/result.json'
before = read(before_path)
archived = {}
for row in before['files']:
    assert sha(row['snapshot']) == row['sha256']
    archived[(key(row['source']), row['sha256'])] = row['snapshot']
for source, snapshot in [
    ('scripts/engine-product/capture-renderer-phases.mjs', 'capture-renderer-phases-first.mjs'),
    ('docs/development/contracts/N08-RENDERER-PHASES.json', 'N08-RENDERER-PHASES-first.json'),
    ('docs/development/contracts/N08-RENDERER-PHASES.json', 'N08-RENDERER-PHASES-early.json'),
]:
    p = root / 'artifacts/engine-product/N08' / snapshot
    archived[(key(source), sha(p))] = p


def include(path):
    hashes[str(path)] = sha(path)


def bind(mapping):
    # Read every unique current file, in bounded parallelism, once per recording.
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(sha, mapping))
    for p, h in mapping.items():
        target = p if sha(p) == h else archived.get((key(p), h))
        assert target and sha(target) == h, p
        include(target)


previous = 'artifacts/engine-product/N08/palette-storage-progress-rpgox8nz/result.json'
bind(read(previous)['hashes'])
include(previous)
include(before_path)
for p in archived.values():
    include(p)
gates = [
    ('N08/renderer-phases/run-uJjdo3', 'FAIL', 1),
    ('N08/renderer-phases/run-LmTF7c', 'FAIL', 1),
    ('N08/shadow-matrix-borrow/run-KQo551', 'PASS', 2),
    ('N08/shadow-matrix-borrow-gpu/run-vkhIMa', 'PASS', 1),
    ('R15/owned-shadow-handoff-gpu/run-srl0Pe', 'PASS', 1),
    ('N08/shadow-matrix-window/run-shgG8z', 'PASS', 1),
]
details = {}
for suffix, status, count in gates:
    p = root / ('artifacts/engine-functional/' + suffix + '/result.json')
    g = read(p)
    assert g['status'] == status and len(g['cases']) == count
    assert all(c['status'] == status for c in g['cases'])
    assert len(g['failures']) == (1 if status == 'FAIL' else 0)
    assert g['skips'] == g['changedInputs'] == []
    bind(g['hashes'])
    bind(g['artifactHashes'])
    include(p)
    details[suffix] = [c.get('details') for c in g['cases']]
work, isolation = details[gates[2][0]]
assert work['fields'] == 1105920 and work['oldArrays'] == 69120 and work['currentArrays'] == 0
assert work['retainedBytes'] == 801792 and isolation['overflowInputs'] == 4
gpu = details[gates[3][0]][0]
assert gpu['borrowComparisons'] == 24 and gpu['pixelsCompared'] == 393216
assert len(gpu['branches']) == 14 and gpu['ownedAfterDispose'] == 0
handoff = details[gates[4][0]][0]
assert handoff['ownedComparisons'] == 12 and len(handoff['branches']) == 14 and handoff['ownedAfterDispose'] == 0
failed = []
for suffix, tick, debt in [('5XZ71G', 43, 100205386), ('YGmrNi', 133, 104707256)]:
    p = root / f'artifacts/engine-product/N08/studio-engine-profile-prepared-sagudE/capture-{suffix}/result.json'
    r = read(p)
    assert r['status'] == 'FAIL' and r['warmupRuntime'] == dict(tick=tick, status='paused')
    assert r['failedRuntime']['hostScheduleOverload'] == dict(version='engine-host-schedule/1', initialDebtNs=debt, tick=tick)
    assert r['cleanupExit'] == dict(code=0, signal=None) and not r.get('forcedCleanup')
    assert r['diagnosticFailure']['trace']['gpu']['status'] == 'NOT_STARTED'
    failed.append(dict(path=str(p), tick=tick, debtNs=debt, cleanupExit=r['cleanupExit'], status='UNRESOLVED_OVERLOAD'))
phase_path = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-sagudE/capture-YGmrNi/renderer-phase-failure-analysis.json'
phase = read(phase_path)
assert phase['status'] == 'FAILED_WINDOW_DIAGNOSTIC_ONLY' and phase['summary']['rows'] == 108
assert phase['summary']['transactions'] == 104 and len(phase['negativeControls']) == 6
bind(phase['bindings'])
include(phase_path)
capture = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-WQan4P/capture-OqMKjM'
for name in ['early-candidate-analysis.json', 'controller-gpu-analysis.json']:
    analysis = read(capture / name)
    bind(analysis['bindings'])
    include(capture / name)
assert analysis['status'] == 'MEASURED_NOT_QUALIFIED' and analysis['measured'] == 166 and len(analysis['pending']) == 1
assert analysis['pending'][0]['status'] == 'PENDING'
assert analysis['queries']['created'] == analysis['queries']['deleted'] == 167 and analysis['queries']['live'] == 0
assert analysis['completedPictureCpuMs']['count'] == 667 and analysis['leftCensoredCpuPicture'] is None
assert len(analysis['negativeControls']) == 10 and analysis['measuredWithoutCompletedFence'] == []
raw = read(capture / 'result.json')
assert raw['status'] == 'PASS' and raw['warmup'] == dict(tick=612, drained=True)
assert raw['beforeFinalPause'] == dict(tick=1530, status='running')
assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
assert raw['profileRuntime']['status'] == 'paused' and not raw['profileRuntime'].get('hostScheduleOverload')
assert raw['audioClosed']['liveCursors'] == 0 and raw['audioClosed']['starts'] == raw['audioClosed']['stops'] == 2
assert raw['measurement']['shadowWork'] == dict(borrowed=771840, copied=0)
ledger = read(capture / 'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == 1532
for prefix in ['renderer-phase', 'shadow-matrix-']:
    for p in (root / 'artifacts/engine-product/N08').glob(prefix+'*.log'):
        include(p)
for name in ['renderer-phases-lint', 'renderer-phases-lint-final', 'renderer-phase-analysis-lint', 'shadow-matrix-typecheck', 'shadow-matrix-lint', 'shadow-matrix-window-lint']:
    assert not (root / ('artifacts/engine-product/N08/'+name+'.log')).read_text(encoding='utf8').strip()
for name in ['RENDERER-PHASES', 'SHADOW-MATRIX-BORROW', 'SHADOW-MATRIX-WINDOW']:
    include('docs/development/contracts/N08-'+name+'.json')
for name in ['prepare-renderer-phases', 'capture-renderer-phases', 'analyze-renderer-phase-failure', 'check-shadow-matrix-borrow', 'check-shadow-matrix-borrow-gpu', 'prepare-shadow-matrix-window', 'capture-shadow-matrix-window']:
    include('scripts/engine-product/'+name+'.mjs')
include(__file__)
record = dict(identity='n08-shadow-matrix-borrow-progress/1', status='VALIDATED_SYNCHRONOUS_PRIVATE_SHADOW_MATRIX_BORROW', qualification='NOT_RUN',
              previous=previous, before=before_path, gates=gates, failedWindows=failed,
              implementation='Shadow casters borrow only existing provenance-branded private numeric matrices through synchronous draw; unproven/shared scratch remains copied. All finite/count/determinant validation, instance upload, generic GL restoration and owned handoff unchanged. No new retained storage or public capability.',
              phaseDiagnostic=dict(path=str(phase_path), summary=phase['summary'], negativeControls=phase['negativeControls']),
              work={k:v for k,v in work.items() if k!='samples'}, isolation=isolation,
              gpu=dict(frozenDepthComparisons=24, pixelFields=393216, originalBranches=gpu['branches'], originalOwnedComparisons=12, liveAfterDispose=0),
              analysis=str(capture/'controller-gpu-analysis.json'), metrics={k:v for k,v in analysis.items() if k not in ['bindings','pairs']},
              warmup=raw['warmup'], beforeFinalPause=raw['beforeFinalPause'], controls=raw['controlActions'], measurement=raw['measurement'], retirement=raw['retirement'],
              limitations=['Full-picture accumulated CPU P95=20.0ms still exceeds16.7ms; difference from prior20.1ms window does not establish a material causal speedup or acceptance.',
                           '166GPU intervals measured;1query remains explicitlyPENDING at capture end although all167objects retired.8.3ms final pending CPU work remains unattributed to completed pictures in the original analysis.',
                           'Two earlier pre-change CPU-phase captures failed during warmup; root processes exited normally, but successful thirteen-owner retirement assertion was not reached. Neither failure is erased by the later successful candidate window.',
                           'Local matrix-copy timing is supporting diagnostic only; it overlapped targeted type/lint checks. Exact values, copy counts, isolation and realGPU assertions establish the change, not an unconfounded end-to-end speedup.',
                           'Early phase samples include instrumentation overhead, exclude waiting through existing pause/resume, and nested subcosts overlap phases. SameTick transactions are valid; earlier overly strict prose corrected and retained.',
                           'Ordinary screenshot inspected and ledger complete. Deferred hearing, actual elevated-terminal requirement, memory failures, other presets/DPI/repetitions/input/OS-present/long-term qualification remain.'],
              next='Address remaining renderer CPU preparation: measured resources/camera and main-draw costs, including repeated static bounds-projection numeric keys and publication admission. Preserve all authoritative numeric checks and current overload baseline; choose work from current source-bound profile and validate ordinary integration.', hashes=hashes)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('shadow-matrix-borrow-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='shadow-matrix-borrow-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('保留两次普通入口预热失败：Tick43/133欠账100.205386/104.707256ms，未改100ms保护。提前CPU观察留下108行/104事务，阴影阶段中位数3.5ms，驱动子区间0.7ms。阴影投射物现仅在同步提交期间借用已证明私有的矩阵，通用/共享scratch仍复制；1152对象60帧减少69120数组及1105920数值复制，原验证与预算不变。24组冻结旧版实际GPU深度393216字段、原14分支及12所有者交接对照、溢出/代际/未证明输入隔离均通过。普通新窗口612Tick预热后15秒记录771840借用/零通用复制、1532提交零遗漏和13进程正常退出；166GPU测量/1未完成、167查询释放，667完整画面累计CPU P95=20.0ms，未宣称性能资格或清除旧过载。')
task['implementation']['remaining'][0] = '阴影私有矩阵重复数组复制已消除，完整画面累计CPU P95仍20.0ms。继续针对资源/相机准备和主绘制中的静态边界投影键、发布准入等实测热点减少重复工作；保持原数值校验、失败与所有权边界。新记录的Tick43/133预热过载未归因、未因单次成功窗口消除。全部60Hz/16.7ms/100ms预算、其他负载/DPI/三次重复、真实呈现、输入与长期档案仍待完成；内存和实际听音待验收不变。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes)),ensure_ascii=True))
