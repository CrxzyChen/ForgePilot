"""Assemble the replay reuse repair with immutable baseline and unpooled timing evidence."""
import copy
import difflib
import hashlib
import json
from pathlib import Path
import sys
import tempfile

def read(p): return json.loads(Path(p).read_text(encoding='utf-8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def ref(p): return dict(path=str(p), sha256=sha(p))

baseline_path = Path('artifacts/engine-functional/R17/P88-02-replay-definition-reuse/run-NUWVnB/result.json')
current_path = Path('artifacts/engine-functional/R17/P88-02-replay-definition-reuse/run-LNZfjS/result.json')
baseline_timing = Path('artifacts/engine-functional/r17-build-replay-baseline-record/record-1oa_pd81/record.json')
current_timing = Path(sys.argv[1])
input_log_path = Path(sys.argv[2])
replay_path = Path('artifacts/engine-functional/R17/P88-02-native-source-replay/run-DmwCQh/result.json')
static_path = Path('artifacts/engine-functional/r17-replay-reuse-verification/run-s_0cwale/result.json')
cache_path = Path('artifacts/r10-native-definition-cache-v1/run-tJcUaK/result.json')
guard_path = Path('artifacts/r10-architecture/P68-01/run-zZobsU/result.json')
baseline, current, before, after = map(read, [baseline_path, current_path, baseline_timing, current_timing])
assert len(baseline['cases']) == len(current['cases']) == 7
assert baseline['changedInputs'] == baseline['skips'] == []
assert [c['id'] for c in baseline['cases']] == [c['id'] for c in current['cases']]
assert len(baseline['failures']) == 3
assert all('stable-admission-and-check-reuse' in c['id'] and '0 !== 1' in c['error'] for c in baseline['failures'])
assert current['status'] == 'PASS' and current['failures'] == current['skips'] == current['changedInputs'] == []
for p, h in {**current['hashes'], **current['artifactHashes']}.items(): assert sha(p) == h, p
for p, h in baseline['hashes'].items(): assert sha(baseline_path.parent / baseline['sourceSnapshots'][p]) == h, p
product = 'studio/workspace/native-replay-admission.ts'
old = (baseline_path.parent / baseline['sourceSnapshots'][product]).read_text(encoding='utf-8')
new = Path(product).read_text(encoding='utf-8')
expected = old.replace('import { prepareNativeProjectDefinition }', 'import { prepareNativeSessionDefinition }')
expected = expected.replace('  const project = prepareNativeProjectDefinition(\n    root,\n    undefined,',
    "  // Replay only reads this internal definition. Share the session owner's bounded,\n  // immutable cache, whose hits revalidate dependency contents and backend identity.\n  const project = prepareNativeSessionDefinition(\n    root,\n    undefined,\n    undefined,")
expected = expected.replace('prepareNativeProjectDefinition(root, undefined, compilerBackend).command',
                            'prepareNativeSessionDefinition(root, undefined, undefined, compilerBackend).command')
assert new == expected, 'Only the frozen replay-owner repair is admitted'
static = read(static_path)
assert static['status'] == 'PASS' and len(static['checks']) == 3 and all(c['exitCode'] == 0 for c in static['checks'])
for p,h in static['hashes'].items(): assert sha(p) == h,p
checks = 7
for path, count in [(replay_path, 3), (input_log_path, 5), (guard_path, 4)]:
    gate = read(path)
    assert gate['status'] == 'PASS' and len(gate['cases']) == count
    assert all(c['status'] == 'PASS' for c in gate['cases'])
    assert not gate.get('failures') and not gate.get('skips') and not gate.get('changedInputs')
    for p,h in {**gate.get('hashes', {}), **gate.get('artifactHashes', {})}.items(): assert sha(p) == h,p
    checks += count
cache = read(cache_path)
assert cache['correctness'] == 'PASS' and cache['cacheHitJsonParses'] == 0 and len(cache['checks']) == 9
for p,h in cache['hashes'].items(): assert sha(p) == h,p
checks += 1
assert before['functionalChecks'] == after['functionalChecks'] == 18
assert before['completeReplies'] == after['completeReplies'] == 594
assert before['checkedReplayTicks'] == after['checkedReplayTicks'] == 4608
timing_actor = 'scripts/engine/measure-r17-build-replay-baseline-v2.mjs'
timing_gate = read(before['gate'])
old_actor = (Path(before['gate']).parent / timing_gate['sourceSnapshots'][timing_actor]).read_text(encoding='utf-8')
expected_actor = old_actor.replace('const fixture = readJson(profile.fixture), prepared = readJson(profile.preparedDelivery),',
    'const preparedPath = process.argv[2] ?? profile.preparedDelivery;\nconst fixture = readJson(profile.fixture), prepared = readJson(preparedPath),')
expected_actor = expected_actor.replace('profile.fixture, profile.preparedDelivery, profile.oracle', 'profile.fixture, preparedPath, profile.oracle')
expected_actor = expected_actor.replace('const files = [...Object.keys(seed.sourceHashes)];', 'const files = Object.keys(seed.sourceHashes);')
expected_actor = expected_actor.replace('c.type)))].sort()', 'c.type)))].sort((a, b) => a < b ? -1 : a > b ? 1 : 0)')
expected_actor = expected_actor.replace('profile: profilePath, hardware: referenceMachine()', 'profile: profilePath, preparedDelivery: preparedPath, hardware: referenceMachine()')
assert Path(timing_actor).read_text(encoding='utf-8') == expected_actor, 'Only prepared-path selection, metadata and equivalent lint corrections changed'
timing_profile = read('docs/testing/R17-BUILD-REPLAY-BASELINE-v2.json')
before_prepared = read(timing_profile['preparedDelivery'])
after_pre = read(Path(after['raw']).parent / 'preactor.json')
after_prepared = read(after_pre['preparedDelivery'])
assert before_prepared['runtimeVersions'] == after_prepared['runtimeVersions']
assert before_prepared['copied'] == after_prepared['copied']
assert set(before_prepared['sources']) == set(after_prepared['sources'])
changed = [p for p,h in before_prepared['sources'].items() if after_prepared['sources'][p] != h]
assert changed == [product], changed
assert len(before['measuredBudgetExceedingGroups']) == 3
assert after['measuredBudgetExceedingGroups'] == []
assert all(r['deadlineStatus'] == 'WITHIN_TARGET' for r in after['coldBuilds'])
checks += 18
comparison = []
for a in before['groups']:
    b = next(b for b in after['groups'] if (b['cell'], b['phase'], b['category']) == (a['cell'], a['phase'], a['category']))
    assert a['n'] == b['n'] == (8 if a['phase'] == 'warm' else 24)
    if a['phase'] == 'measured':
        comparison.append(dict(cell=a['cell'], category=a['category'], n=24, beforeP95Ms=a['p95'], afterP95Ms=b['p95'],
                               beforeMaxMs=a['max'], afterMaxMs=b['max'], beforeExceedances=a['exceedances'], afterExceedances=b['exceedances']))
rows = read(next(p for p in current['artifactHashes'] if p.endswith('observations.json')))

def verify_work(row):
    assert row['first']['loads'] - row['before']['loads'] == 1
    assert row['after']['loads'] == row['first']['loads']
    assert row['after']['hits'] - row['first']['hits'] == 6
    assert row['after']['entries'] <= 4 and row['after']['chargedBytes'] <= 8388608

work = [r for r in rows if 'times' in r]
assert len(work) == 3
for row in work: verify_work(row)
negative = []
for name in ['uncached-admission', 'repeated-load', 'missing-check', 'entry-overflow', 'byte-overflow']:
    row = copy.deepcopy(work[0])
    if name == 'uncached-admission': row['first']['loads'] = row['before']['loads']
    elif name == 'repeated-load': row['after']['loads'] += 1
    elif name == 'missing-check': row['after']['hits'] -= 1
    elif name == 'entry-overflow': row['after']['entries'] = 5
    else: row['after']['chargedBytes'] = 8388609
    try: verify_work(row)
    except AssertionError: negative.append(name)
    else: raise AssertionError('Corrupted work evidence accepted: ' + name)
parent = Path('artifacts/engine-functional/r17-replay-definition-reuse-record'); parent.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
diff = out / 'product.diff'; diff.write_text(''.join(difflib.unified_diff(old.splitlines(True),new.splitlines(True),fromfile='frozen-before',tofile=product)),encoding='utf-8')
report = dict(identity='r17-replay-definition-reuse-record/1', status='SCOPED_REPAIR_AND_BASELINE_RECORDED',
              receipts={name:ref(path) for name,path in [('baseline',baseline_path),('current',current_path),('baselineTiming',baseline_timing),('currentTiming',current_timing),
                       ('originalReplay',replay_path),('originalInputLog',input_log_path),('definitionCache',cache_path),('dependencyGuard',guard_path),('static',static_path)]},
              product=dict(path=product, sha256=sha(product), diff=ref(diff)), functionalChecks=checks,
              work=work, negativeControls=negative, measuredComparisons=comparison,
              functional='PASS_WITHIN_RECORDED_SCOPES', workCapacity='EXISTING_4_ENTRY_8_MIB_OWNER_REUSED_AND_INVALIDATION_PRESERVED',
              performance='ALL_RECORDED_8_PLUS_24_GROUPS_WITHIN_TARGET_NOT_TAIL_QUALIFICATION',
              diagnostic='Internal stage partition, observer overhead and retained-memory calibration NOT_RUN',
              measurementApplicability='Identical workload/assertions/8+24 grouping. Only current prepared-delivery argument and metadata plus equivalent lint fixes changed the timing actor; work actor emitted JS equality checked. Exactly one prepared product source changed; copied binaries and runtime versions identical.',
              evidenceReuse='Baseline and current timing auditor receipts reused after complete per-reply/file checks; native binary epoch and other original scope limitations remain. No installation or active client replacement.',
              qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48')
path = out / 'record.json'; path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(path),sha256=sha(path),checks=checks,negativeControls=len(negative))))
