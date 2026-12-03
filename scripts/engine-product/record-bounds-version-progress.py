"""Bind bounds-key implementation and actual unresolved cold-window evidence."""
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
hashes, archived = {}, {}
before_path = 'artifacts/engine-product/N08/bounds-version-key-before-s64385o_/result.json'
for row in read(before_path)['files']:
    assert sha(row['snapshot']) == row['sha256']
    archived[(key(row['source']), row['sha256'])] = row['snapshot']
for source, snapshot in [
    ('studio/electron/renderer/studio-bounds-projection-cache.ts', 'bounds-version-first.ts'),
    ('scripts/engine-product/check-bounds-version-key.mjs', 'check-bounds-version-key-first.mjs'),
    ('scripts/engine-product/analyze-cold-commit-gaps.mjs', 'analyze-cold-commit-gaps-first.mjs'),
    ('scripts/engine-product/prepare-cold-schedule-stages.mjs', 'prepare-cold-schedule-stages-first.mjs'),
]:
    p = root/'artifacts/engine-product/N08'/snapshot
    archived[(key(source), sha(p))] = p


def include(path):
    hashes[str(path)] = sha(path)


def bind(mapping):
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(sha, mapping))
    for p, h in mapping.items():
        target = p if sha(p) == h else archived.get((key(p), h))
        assert target and sha(target) == h, p
        include(target)


previous = 'artifacts/engine-product/N08/shadow-matrix-borrow-progress-4d2ih8tp/result.json'
bind(read(previous)['hashes'])
include(previous)
include(before_path)
for p in archived.values():
    include(p)
gates = [
    ('R15/studio-bounds-projection/run-GTHGBA', 'PASS', 1),
    ('R15/studio-bounds-input/run-wWLshT', 'PASS', 1),
    ('R15/studio-bounds-projection/run-ea4F2V', 'PASS', 1),
    ('R15/studio-bounds-input/run-aLmD1d', 'PASS', 1),
    ('N08/bounds-version-key/run-JebBVb', 'PASS', 3),
    ('N08/bounds-version-window/run-5cLDwR', 'FAIL', 1),
    ('N08/cold-host-profile/run-t9bJ0E', 'FAIL', 1),
    ('N08/cold-schedule-stages/run-PAuYnx', 'FAIL', 1),
]
details = {}
for suffix, status, count in gates:
    p = root/('artifacts/engine-functional/'+suffix+'/result.json')
    g = read(p)
    assert g['status'] == status and len(g['cases']) == count
    assert all(c['status'] == status for c in g['cases'])
    assert len(g['failures']) == (1 if status == 'FAIL' else 0)
    assert g['skips'] == g['changedInputs'] == []
    bind(g['hashes'])
    bind(g['artifactHashes'])
    include(p)
    details[suffix] = [c.get('details') for c in g['cases']]
regions, isolation, work = details[gates[4][0]]
assert regions['drawables'] == 1152 and regions['comparisons'] == 2331
assert regions['changedProjectionLanes'] == 16 and regions['invalidModels'] == 3
assert isolation['foreignRejected'] == 4 and isolation['scalarInvalidations'] == 10
assert isolation['overflow'] == 4 and isolation['byteCap'] == 4194304
assert work['originalComparisons'] == 2580480 and work['currentComparisons'] == 614400
assert work['retainedBytes'] == 1099432
failed = []
for prepared, capture, tick, debt in [
    ('xn6afO', '2pH6lR', 31, 108541690),
    ('xn6afO', 'RofMo7', 137, 103144288),
    ('P12t4N', 'FvoNex', 28, 100184791),
]:
    p = root/f'artifacts/engine-product/N08/studio-engine-profile-prepared-{prepared}/capture-{capture}/result.json'
    r = read(p)
    assert r['status'] == 'FAIL' and r['warmupRuntime'] == dict(tick=tick, status='paused')
    assert r['failedRuntime']['hostScheduleOverload'] == dict(version='engine-host-schedule/1', initialDebtNs=debt, tick=tick)
    assert r['cleanupExit'] == dict(code=0, signal=None) and not r.get('forcedCleanup')
    failed.append(dict(path=str(p), tick=tick, debtNs=debt, cleanupExit=r['cleanupExit'], status='UNRESOLVED_OVERLOAD'))
profile_dir = root/'artifacts/engine-product/N08/studio-engine-profile-prepared-xn6afO/capture-RofMo7'
raw = read(profile_dir/'result.json')
assert not raw.get('profileCaptureError')
assert raw['earlyBounds'] == dict(version='n08-bounds-keys/1', versioned=118424, generic=0, slots=1184240)
profiles = {}
for kind, samples in [('main',1875), ('renderer',1902)]:
    p = profile_dir/f'cold-{kind}-cpu-analysis.json'
    a = read(p)
    assert a['status'] == 'ATTRIBUTED_FAILED_COLD_WINDOW_NOT_QUALIFIED' and a['samples'] == samples
    bind(a['bindings'])
    include(p)
    profiles[kind] = dict(path=str(p), samples=samples, durationMs=a['recordedDurationMs'], owners=a['owners'])
gap_path = root/'artifacts/engine-product/N08/cold-commit-gaps-w1Kmzg/result.json'
gaps = read(gap_path)
assert gaps['status'] == 'FAILED_WINDOW_INTERVALS_ANALYZED' and len(gaps['negativeControls']) == 5
assert gaps['summaries'][0]['gapsMs']['count'] == 29 and gaps['summaries'][0]['gapsMs']['max'] == 27.355
bind(gaps['bindings'])
include(gap_path)
stage_path = root/'artifacts/engine-product/N08/studio-engine-profile-prepared-P12t4N/capture-FvoNex/cold-schedule-analysis.json'
stages = read(stage_path)
assert stages['status'] == 'FAILED_COLD_STAGES_ANALYZED_NOT_QUALIFIED'
assert stages['rows'] == 182 and stages['overwritten'] == 0 and len(stages['pairs']) == 27 and len(stages['negativeControls']) == 6
assert stages['summary']['completionAckMs']['count'] == 26
bind(stages['bindings'])
include(stage_path)
for prefix in ['bounds-version-', 'cold-host-', 'cold-commit-gaps-', 'cold-schedule-']:
    for p in (root/'artifacts/engine-product/N08').glob(prefix+'*.log'):
        include(p)
for name in ['bounds-version-typecheck', 'bounds-version-lint-final', 'bounds-version-window-lint', 'cold-host-profile-lint', 'cold-host-analysis-lint', 'cold-schedule-lint', 'cold-schedule-analysis-lint']:
    assert not (root/('artifacts/engine-product/N08/'+name+'.log')).read_text(encoding='utf8').strip()
for name in ['BOUNDS-VERSION-KEY', 'BOUNDS-VERSION-WINDOW', 'COLD-HOST-PROFILE', 'COLD-SCHEDULE-STAGES']:
    include('docs/development/contracts/N08-'+name+'.json')
for name in ['check-bounds-version-key','prepare-bounds-version-window','capture-bounds-version-window','profile-cold-host','analyze-cold-host-profile','analyze-cold-commit-gaps','prepare-cold-schedule-stages','capture-cold-schedule-stages','analyze-cold-schedule-stages']:
    include('scripts/engine-product/'+name+'.mjs')
include(__file__)
record = dict(identity='n08-bounds-version-progress/1', status='VALIDATED_PRIVATE_BOUNDS_VERSION_KEYS_WITH_UNRESOLVED_COLD_OVERLOAD', qualification='NOT_RUN',
    previous=previous, before=before_path, gates=gates, failedWindows=failed,
    implementation='Provenance-checked private model/projection versions replace32 numeric matrix-key lanes;10 scalar keys remain exact. Generic42-key fallback and all original projection/model validation unchanged. Retained retired versions charged256B per row within original4096row/4MiB bound. Callback and nested region copy semantics preserved; no public protocol or GPU math change.',
    regions=regions, isolation=isolation, work={k:v for k,v in work.items() if k!='samples'}, earlyOrdinaryWork=raw['earlyBounds'],
    coldProfiles=profiles, commitGaps=dict(path=str(gap_path), summaries=[{k:v for k,v in s.items() if k!='intervals'} for s in gaps['summaries']], negativeControls=gaps['negativeControls']),
    coldStages=dict(path=str(stage_path), summary=stages['summary'], rows=182, pairedTicks=27, negativeControls=stages['negativeControls']),
    limitations=['Three current ordinary windows failed before600Tick warmup; no new15second complete window, frame P95, full13-owner success retirement or performance qualification. Normal root cleanup0 is not substituted for those checks.',
        '118424 versioned calls and zero generic calls establish early ordinary integration only within failed profiled window. Isolated paired key timing is not end-to-end throughput.',
        'Main idle sample weight80.53% and main-clock16.34ms median before reply motivate Worker/native/transport attribution; neither establishes a unique cause. Profile overhead differs between windows.',
        'Tick28 final completion acknowledgement remains unobserved beyond freeze. Native clock gaps are independent of main/V8 clocks;108.54ms debt is accumulated, not a single108ms blocking function.',
        'First diagnostic builder failed its exact source-rewrite assertion before build; corrected adapter and original failure log retained. First lint failures and source snapshots retained. First two original bounds gates precede final callback-order extraction; final two gates validate current implementation.',
        'Historical shadow-window20.0ms CPU P95 is prior-source evidence, not a current bounds measurement. Hearing remains deferred by user; actual elevated terminal still awaited for heap sampling; memory failure and all other device/preset/DPI/repetition/input/present obligations remain.'],
    next='Instrument bounded Worker/native request, parse, pose/projection and reply stages on the current ordinary build to locate the16.34ms main-clock pre-reply interval. Preserve failure baselines; implement and verify the responsible owner before performance qualification.',hashes=hashes)
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('bounds-version-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='bounds-version-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('边界投影缓存现以私有矩阵版本替代32个重复数值键，保留10个精确标量、通用42键回退、原验证及4096行/4MiB预算。1152对象2331对照、16投影维度、非法矩阵/外来版本/标量失效/深拷贝/容量和原交互门禁通过；1024对象60帧比较次数2580480→614400，配对键准备中位数0.387125→0.1614ms，仅为局部诊断。普通入口三窗口在Tick31/137/28欠账失败并正常根进程清理，未获得完整预热/15秒通过。采样窗118424次版本键、零回退；1875主进程/1902渲染样本与提交时钟均归档。另182行有界主进程计时配对27Tick：执行中位数18.1662ms，回复到达前16.3443ms，回复准入0.988ms、发布0.7487ms、确认0.2974ms；末Tick确认未观察。全部失败保留，不更新性能验收。')
task['implementation']['remaining'][0] = '当前边界版本键局部行为已验证，普通入口仍有冷启动累计欠账：Tick31/137/28失败。先细分主进程收到回复前16.3443ms中位区间中的Worker/原生请求、解析、姿态/投影和传输等待，修复实测责任方并复验普通入口。三次失败未到600Tick预热，不能沿用改动前20.0ms作为当前完整画面结果；最后一次确认在过载冻结后未观察。60Hz/16.7ms/100ms、其他负载/DPI/三次重复、真实呈现、输入、长期内存和实际听音仍待验收。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes)),ensure_ascii=True))
