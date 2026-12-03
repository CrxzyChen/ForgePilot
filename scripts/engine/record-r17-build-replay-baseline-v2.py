"""Audit complete MCP replies and fixed per-category baseline sampling, never tail qualification."""
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile


def read(p): return json.loads(Path(p).read_text(encoding='utf-8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()


gate_path = Path(sys.argv[1])
gate = read(gate_path)
assert gate['status'] == 'PASS' and len(gate['cases']) == 18
assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
assert all(c['status'] == 'PASS' for c in gate['cases'])
bindings = {str(gate_path): sha(gate_path), str(Path(__file__)): sha(__file__)}
for p, h in gate['hashes'].items():
    # A historical failure baseline binds preserved bytes, not the later implementation.
    snapshot = gate_path.parent / gate['sourceSnapshots'][p]
    assert sha(snapshot) == h, p
    bindings[str(snapshot)] = h
for p, h in gate['artifactHashes'].items():
    assert sha(p) == h, p
    bindings[p] = h
samples_path = next(p for p in gate['artifactHashes'] if p.endswith('samples.json'))
pre_path = next(p for p in gate['artifactHashes'] if p.endswith('preactor.json'))
raw, pre = read(samples_path), read(pre_path)
root = Path(samples_path).parent
assert pre['actorsStarted'] == 0 and len(pre['cells']) == 6
assert len(raw['samples']) == 594
profile_path = 'docs/testing/R17-BUILD-REPLAY-BASELINE-v2.json'
profile = read(gate_path.parent / gate['sourceSnapshots'][profile_path])
assert (profile['warmOperations'], profile['measuredOperations'], profile['hotP95TargetMs'], profile['coldBuildDeadlineMs']) == (8, 24, 1000, 60000)
groups, cold, descriptors = [], [], {}
for cell in pre['cells']:
    cell_id = cell['id']
    cell_rows = [r for r in raw['samples'] if r['cell'] == cell_id]
    assert len(cell_rows) == 99
    for role in ['development', 'release', 'hot']:
        transcript = root / f"{cell['mode']}-{cell['preset']}-{role}-wire.jsonl"
        replies = [json.loads(line) for line in transcript.read_text(encoding='utf-8').splitlines()]
        rows = [r for r in cell_rows if (r['category'] != 'build.windows' if role == 'hot' else r['category'] == 'build.windows' and r['index'] == role)]
        assert len(replies) == len(rows) == (97 if role == 'hot' else 1)
        assert len({r['id'] for r in replies}) == len(replies)
        for reply, sample in zip(replies, rows):
            assert reply['id'] == sample['requestId'] and not reply.get('error')
            assert not reply['result'].get('isError') and sample['status'] == 'PASS'
            assert math.isclose(sample['ms'], sample['receivedAt'] - sample['startedAt'], abs_tol=1e-6)
            assert sample['launchMs'] >= sample['ms'] >= 0
            value = reply['result']['structuredContent']
            if sample['category'] == 'replay.run':
                assert value['status'] == 'completed' and value['passed'] is True
                assert value['comparison'] == 'CHECKED' and value['tick'] == 24
                assert value['fullHistoryRetained'] == 0
                assert [r['sha256'] for r in value['hashes']] == cell['expected']
                assert [r['tick'] for r in value['hashes']] == list(range(1, 25))
                assert all(r['matched'] is True for r in value['hashes'])
            elif sample['category'] == 'runtime.sdk.describe':
                assert (value['sdkVersion'], value['state'], value['qualification']) == ('game-sdk/2', 'selection-checked', 'NOT_EVALUATED')
                key = (cell['preset'], 'sdk')
                assert descriptors.setdefault(key, value) == value
            elif sample['category'] == 'component.types':
                assert set(cell['expectedComponentTypes']) <= {t['type'] for t in value}
                key = (cell['preset'], 'components')
                assert descriptors.setdefault(key, value) == value
            else:
                assert sample['category'] == 'build.windows' and value['ok'] and value['profile'] == role
                assert sha(value['zipPath']) == value['zipSha256']
                for p, h in value['files'].items(): assert sha(Path(value['outputDirectory']) / p) == h, p
                assert read(Path(cell['roots'][role]['path']) / '.aigame/local/builds' / (role + '.json')) == value
                cold.append(dict(cell=cell_id, profile=role, requestMs=sample['ms'], processColdMs=sample['launchMs'],
                                 deadlineStatus='WITHIN_TARGET' if sample['launchMs'] <= 60000 else 'EXCEEDS_TARGET'))
    for phase, count in [('warm', 8), ('measured', 24)]:
        for category in profile['hotCategories']:
            rows = [r for r in cell_rows if r['phase'] == phase and r['category'] == category]
            assert len(rows) == count and [r['index'] for r in rows] == list(range(count))
            values = sorted(r['ms'] for r in rows)
            group = dict(cell=cell_id, phase=phase, category=category, n=count,
                         p50=values[math.ceil(count*.5)-1], p95=values[math.ceil(count*.95)-1], max=values[-1],
                         exceedances=sum(v > 1000 for v in values), qualification='NOT_RUN')
            recorded = next(g for g in raw['groups'] if (g['cell'], g['phase'], g['category']) == (cell_id, phase, category))
            for key in ['n', 'p50', 'p95', 'max', 'exceedances']: assert group[key] == recorded[key], key
            group['baselineBudget'] = 'WITHIN_TARGET' if group['p95'] <= 1000 else 'EXCEEDS_TARGET'
            assert group['baselineBudget'] == recorded['baselineBudget']
            groups.append(group)
assert len(groups) == 36 and len(cold) == 12
parent = Path('artifacts/engine-functional/r17-build-replay-baseline-record')
parent.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
report = dict(identity='r17-build-replay-baseline-record/2', status='RECORDED', gate=str(gate_path), gateSha256=sha(gate_path),
              raw=samples_path, functionalChecks=18, completeReplies=594, coldBuilds=cold, groups=groups,
              replayRuns=192, checkedReplayTicks=4608, exactCrossEntryDescriptorPresets=3,
              measuredBudgetExceedingGroups=[g for g in groups if g['phase']=='measured' and g['baselineBudget']=='EXCEEDS_TARGET'],
              dimensions=profile['dimensions'], bindings=bindings,
              limitations=['8+24 baseline only; no 3x100 qualification', 'Human path, internal phases, memory and observer overhead unmeasured',
                           'Native binary bytes bound; no new Cargo/source-build qualification or Player window/device launch'],
              qualification='NOT_RUN', formalAdmission=False)
path = out / 'record.json'
path.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(path=str(path), sha256=sha(path), functionalChecks=18, measuredExceedingGroups=len(report['measuredBudgetExceedingGroups']))))
