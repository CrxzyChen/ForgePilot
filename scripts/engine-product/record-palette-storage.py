"""Bind actual fixed-storage work, GPU correctness, timing limits and ordinary entry."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
key = lambda p: str(pathlib.Path(p).resolve()).lower()
hashes = {}
before_path = 'artifacts/engine-product/N08/palette-storage-before-5_biuiq8/result.json'
before = read(before_path)
assert sha(before['snapshot']) == before['sha256']
archived = {(key(before['source']), before['sha256']): before['snapshot']}
for source, snapshot in [
    ('scripts/engine-product/check-palette-storage.mjs', 'check-palette-storage-first.mjs'),
    ('scripts/engine-product/check-palette-storage-paired.mjs', 'check-palette-storage-paired-first.mjs'),
    ('docs/development/contracts/N08-PALETTE-STORAGE-PAIRED.json', 'N08-PALETTE-STORAGE-PAIRED-first.json'),
]:
    p = root / 'artifacts/engine-product/N08' / snapshot
    archived[(key(source), sha(p))] = p


def include(p):
    hashes[str(p)] = sha(p)


def bind(mapping):
    for p, h in mapping.items():
        target = p if sha(p) == h else archived.get((key(p), h))
        assert target and sha(target) == h, p
        include(target)


previous = 'artifacts/engine-product/N08/frustum-version-hit-progress-i4gl6yq7/result.json'
bind(read(previous)['hashes'])
include(previous)
include(before_path)
for p in archived.values():
    include(p)
gates = [
    ('N08/palette-storage/run-KPL40h', 1),
    ('R15/studio-skin-batch-gpu/run-pKhKdU', 1),
    ('R15/readback-scratch/run-0yzG3Q', 1),
    ('N08/palette-storage-window/run-6N0MXz', 1),
    ('N08/palette-storage-paired/run-QqcNoi', 1),
    ('N08/palette-storage-paired/run-8oRnRD', 1),
]
details = {}
for suffix, count in gates:
    path = root / ('artifacts/engine-functional/' + suffix + '/result.json')
    g = read(path)
    assert g['status'] == 'PASS' and len(g['cases']) == count
    assert all(c['status'] == 'PASS' for c in g['cases'])
    assert g['failures'] == g['skips'] == g['changedInputs'] == []
    bind(g['hashes'])
    bind(g['artifactHashes'])
    include(path)
    details[suffix] = g['cases'][0]['details']
work = details[gates[0][0]]
assert work['fields'] == 5504 and work['stateChecks'] == 99
assert len(work['coldFailures']) == 3 and len(work['warmFailures']) == 2 and work['ownedAfterClose'] == 0
assert len(details[gates[1][0]]['cases']) == 20 and details[gates[1][0]]['ownedAfterTeardown'] == 0
controller = details[gates[2][0]]
assert controller['vertexFieldsCompared'] == 10*32*1536*16 and len(controller['negativeAndOwnershipCases']) == 9
assert controller['scratchProof']['fields'] == 10371072 and controller['scratchProof']['closedScratchBytes'] == 0
assert controller['scratchProof']['actualAsyncCancelled'] and controller['scratchProof']['split']['batchReadbacks'] == 2
assert controller['ownedAfterClose'] == 0
paired = details[gates[-1][0]]
assert paired['fields'] == 31457280 and paired['validPairs'] == 30
assert paired['created'] == paired['deleted'] == 80 and paired['ownedAfterClose'] == 0
assert len(paired['rows']) == 40 and sum(r['warmup'] for r in paired['rows']) == 10
for r in paired['rows']:
    assert r['order'] == (['current', 'original'] if r['step'] % 2 else ['original', 'current'])
    for name in ['original', 'current']:
        assert r[name]['status'] == 'MEASURED'
        report = r[name]['report']
        assert report['residentInputKernels'] == 4 and report['residentUniqueOutputs'] == 128
        assert report['batchValidatedOutputs'] == (r['step']+1)*128
        assert report['copiedOutputBytes'] == (r['step']+1)*3145728
capture = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-gKB8A4/capture-h6z97a'
for name in ['early-candidate-analysis.json', 'controller-gpu-analysis.json']:
    analysis = read(capture / name)
    bind(analysis['bindings'])
    include(capture / name)
assert analysis['status'] == 'MEASURED_NOT_QUALIFIED' and analysis['measured'] == 162 and analysis['pending'] == []
assert analysis['queries']['created'] == analysis['queries']['deleted'] == 162 and analysis['queries']['live'] == 0
assert analysis['leftCensoredCpuPicture'] is None and analysis['completedPictureCpuMs']['count'] == 649
assert len(analysis['negativeControls']) == 10
raw = read(capture / 'result.json')
assert raw['warmup'] == dict(tick=614, drained=True) and raw['beforeFinalPause'] == dict(tick=1531, status='running')
assert raw['status'] == 'PASS' and raw['profileRuntime']['status'] == 'paused' and not raw['profileRuntime'].get('hostScheduleOverload')
assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
assert raw['audioClosed']['liveCursors'] == 0 and raw['audioClosed']['starts'] == raw['audioClosed']['stops'] == 2
assert raw['measurement']['paletteWork'] == dict(storage=dict(calls=0, bytes=0), batch=dict(calls=5248, bytes=5373952), direct=dict(calls=0, bytes=0))
ledger = read(capture / 'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == 1532
for p in (root / 'artifacts/engine-product/N08').glob('palette-storage-*.log'):
    include(p)
for name in ['palette-storage-typecheck', 'palette-storage-lint-final', 'palette-storage-paired-lint-final']:
    assert not (root / ('artifacts/engine-product/N08/' + name + '.log')).read_text(encoding='utf8').strip()
for name in ['PALETTE-STORAGE', 'PALETTE-STORAGE-WINDOW', 'PALETTE-STORAGE-PAIRED']:
    include('docs/development/contracts/N08-' + name + '.json')
for name in ['check-palette-storage', 'prepare-palette-storage-window', 'capture-palette-storage-window', 'check-palette-storage-paired']:
    include('scripts/engine-product/' + name + '.mjs')
include('artifacts/engine-product/N08/prepare-palette-storage-window-first.mjs')
include(__file__)
record = dict(identity='n08-palette-storage-progress/1', status='VALIDATED_FIXED_PALETTE_STORAGE', qualification='NOT_RUN',
              previous=previous, before=before_path, gates=gates,
              implementation='Allocate fixed immutable RGBA32F palette storage once per admitted kernel; batch/direct updates use texSubImage2D. Preserve original output validation, adjacent palette reuse, GL state and rollback/retirement boundaries. Existing payload charge unchanged; cold allocations include kernels borrowing adjacent palettes.',
              work=work, originalBatchCases=details[gates[1][0]]['cases'],
              controller=dict(fields=controller['vertexFieldsCompared'], negativeCases=controller['negativeAndOwnershipCases'], scratchFields=controller['scratchProof']['fields'], closedScratchBytes=0),
              paired={k: v for k, v in paired.items() if k != 'rows'},
              rejectedTiming=dict(gate=gates[-2][0], conclusion='NOT_USABLE_FOR_SPEEDUP', reason='Query end was after the existing fence flush; hidden-window intervals approximately1s. Retained full raw observations and matching31,457,280GPU fields. First run also overlapped a lint invocation. Corrected end placement precedes the existing fence; second run had no overlapping checks.'),
              toolingFailures=['Initial prepare wrapper matched duplicate source anchors; exact newline anchors fixed before successful build.',
                               'Initial correctness-script lint rejected reserved module variable; renamed modulePath without behavioral change.',
                               'Paired-script first lint invoked ESLint without repository config; actual repository Oxlint then identified ambiguous Buffer/string inference, fixed by explicit String conversion. All failed logs and old bound sources retained.'],
              analysis=str(capture / 'controller-gpu-analysis.json'), metrics={k: v for k, v in analysis.items() if k not in ['bindings', 'pairs']},
              controls=raw['controlActions'], warmup=raw['warmup'], beforeFinalPause=raw['beforeFinalPause'], measurement=raw['measurement'], retirement=raw['retirement'],
              limitations=['Fixed storage removes recurring storage-definition commands; this does not establish a meaningful speedup. Corrected paired medians original9.754624ms/current9.56928ms, paired median difference-0.044032ms with broad mixed-sign variation.',
                           'Ordinary649complete pictures accumulated CPU P95=20.1ms still exceeds16.7ms;162GPU batches P95=8.845312ms. Different single windows do not prove causal full-frame improvement.',
                           'Counter interval spans paused observations and differs from trace boundaries; no equality claim between5248uploads and162GPU batches.',
                           'Query timer includes command scheduling gaps; isolated hidden test is not ordinary frame, input or OS presentation acceptance.',
                           'Cold immutable allocation may increase actual initial memory for borrowed-palette kernels despite unchanged charged budget. Memory qualification remains open.',
                           'Ordinary ledgers are complete,13processes retired normally, screenshot inspected. Deferred listening, actual elevated-terminal requirement, prior overloads and all other qualification failures remain.'],
              next='Continue the measured renderer transaction and publication CPU hotspots against the20.1ms complete-picture P95. Inspect repeated immutable resource/admission work using current source-bound profiling, freeze its invalidation/ownership and failure boundaries, then implement and verify ordinary-entry behavior. No further palette speedup claim without stronger measurements.', hashes=hashes)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('palette-storage-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='palette-storage-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('固定骨骼纹理改为每内核一次不可变分配，直接/批量更新使用texSubImage2D，原预算、相邻共享、数值校验、GL状态与失败回滚保留；5504字段及99次状态检查、3冷失败/2热失败、原20项批量与完整控制器回读断言通过。普通窗口614Tick预热后15秒无过载，1532提交零遗漏、13进程退出，运行期间5248更新且零存储重定义；162GPU计时全部测量/释放，649完整画面累计CPU P95=20.1ms。修正隐藏窗口计时边界后30组交替对照31457280字段逐位一致、80查询释放；新旧中位数9.56928/9.754624ms但差值波动较大，不宣称明显加速。原异常计时和工具失败全部保留，性能资格仍NOT_RUN。')
task['implementation']['remaining'][0] = '固定纹理存储重复定义已消除，完整画面累计CPU P95仍20.1ms；新旧配对GPU计时未建立明显加速。下一步针对当前渲染事务及发布CPU热点定位重复的不可变资源/准入工作，冻结版本失效和所有权边界后实现并验证普通入口。旧完整workspace.execute/read_state观察成本、全部60Hz/16.7ms/100ms预算及所有负载/DPI/三次重复、真实呈现、输入与持续档案仍待完成；内存与实际听音待验收不变。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes)), ensure_ascii=True))
