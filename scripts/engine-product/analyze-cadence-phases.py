"""Require actual per-actor pose age and actual GPU work before throughput decisions."""
import copy
import hashlib
import json
import math
import sys
from collections import Counter
from pathlib import Path

ROOT = Path.cwd()
BASE = ROOT/'artifacts/engine-product/N08'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def window(raw, policy):
    assert raw['status'] == 'PASS' and raw['sourcePreserved']
    assert raw['exit'] == dict(code=0, signal=None) and raw['retirement'] == dict(checked=11, alive=[])
    assert len(raw['negativeControls']) == len(set(raw['negativeControls'])) == 12
    assert raw['draws']['failedDraws'] == 0 and len(raw['draws']['frames']) == 4200
    assert not raw['rendererBefore']['worker'] and not raw['workerAfterStop']
    assert raw['rendererBefore']['attributes']['preserveDrawingBuffer']
    assert not raw['rendererBefore']['attributes']['desynchronized']
    profile = raw['measurement']['profile']
    assert profile['objects'] == 1198 and profile['rendererBackend'] == 'direct'
    assert profile['cadencePolicy'] == policy
    trace = raw['cadencePhases']
    assert trace['identity'] == 'n08-cadence-phases-observation/1' and trace['overflow'] == 0
    rows = trace['frames']; assert len(rows) == 602
    assert [r['ordinal'] for r in rows] == list(range(601, 1203))
    previous, refreshed_at, checks, ages = {}, {}, 0, []
    for i, row in enumerate(rows):
        assert isinstance(row['frame'], int) and (i == 0 or row['frame'] == rows[i-1]['frame']+1)
        actors = {a['actor']: a for a in row['actors']}
        assert len(actors) == len(row['actors']) == 32
        if previous:
            assert set(actors) == set(previous)
        refreshed = 0
        for actor, a in actors.items():
            assert a['cadence'] == 4  # frozen ordinary fixture, not a generic-policy constraint
            assert all(isinstance(a[k], int) and a[k] >= 0 for k in ['poseFrame', 'sampledTick', 'clockTick'])
            assert a['sampledTick'] <= a['clockTick'] and a['poseFrame'] <= row['frame']
            age = row['frame']-a['poseFrame']; ages.append(age)
            if a['clockTick'] != a['sampledTick']:
                assert age < a['cadence']
            fresh = a['poseFrame'] == row['frame']
            if fresh:
                refreshed += 1
                assert a['sampledTick'] == a['clockTick']
                if actor in refreshed_at:
                    assert row['frame']-refreshed_at[actor] <= 4
                refreshed_at[actor] = row['frame']
            if previous:
                prior = previous[actor]
                assert a['clockTick'] >= prior['clockTick']
                if not fresh:
                    assert a['poseFrame'] == prior['poseFrame'] and a['sampledTick'] == prior['sampledTick']
            checks += 1
        assert refreshed == row['refreshed']
        previous = actors
    batches = {}
    trailing = []
    for batch in trace['batches']:
        ordinal = batch['afterOrdinal']+1
        assert isinstance(ordinal, int) and 601 <= ordinal <= 1203
        assert batch['outputs'] > 0 and batch['vertices'] == batch['outputs']*384
        if ordinal == 1203:
            trailing.append(batch); continue
        assert ordinal not in batches
        batches[ordinal] = batch
    for row in rows:
        if row['refreshed']:
            assert row['ordinal'] in batches
            assert batches[row['ordinal']]['outputs'] == row['refreshed']*4
        else:
            assert row['ordinal'] not in batches
    if policy == 'actor-phase/1':
        assert max(b['outputs'] for b in batches.values()) < 128
        assert all(r['refreshed'] > 0 for r in rows)
    else:
        assert set(r['refreshed'] for r in rows) == {0, 32}
        assert {b['outputs'] for b in batches.values()} == {128}
    frames = raw['draws']['frames']; times = [f['drawStartMs'] for f in frames]
    assert all(math.isfinite(t) for t in times) and all(a < b for a, b in zip(times, times[1:]))
    seconds = (times[-1]-times[599])/1000
    fresh = sum(not f['reusedPixels'] for f in frames[600:])
    return dict(seconds=seconds, successfulCallbacksPerSecond=3600/seconds,
                freshPictures=fresh, freshPicturesPerSecond=fresh/seconds,
                matchedActorDecisions=checks, observedFrames=len(rows), maximumPoseAgeFrames=max(ages),
                refreshHistogram=dict(Counter(r['refreshed'] for r in rows)),
                actualBatchHistogram=dict(Counter(b['outputs'] for b in batches.values())),
                matchedActualGpuBatches=len(batches), trailingBatches=trailing,
                nativeHz=raw['measurement']['commitWindow']['commitsPerSecond'])


def analyze(a, b):
    left, right = window(a, 'synchronous/1'), window(b, 'actor-phase/1')
    profiles = [{k:v for k,v in r['measurement']['profile'].items() if k != 'cadencePolicy'} for r in [a,b]]
    assert profiles[0] == profiles[1]
    gain = right['successfulCallbacksPerSecond']/left['successfulCallbacksPerSecond']-1
    fresh_gain = right['freshPicturesPerSecond']/left['freshPicturesPerSecond']-1
    return dict(windows=[left,right], relativeGain=gain, freshRelativeGain=fresh_gain,
                requiredGain=.05, decision='ELIGIBLE_FOR_INPUT_ABBA' if gain >= .05 and fresh_gain >= 0 else 'REJECT_ORDINARY_BENEFIT',
                qualification='NOT_RUN')


if __name__ == '__main__':
    paths = list(map(lambda p: Path(p).resolve(), sys.argv[1:3])); assert len(paths) == 2
    a,b = map(read, paths); result = analyze(a,b); negatives = []
    for name, mutate in [
        ('missing-frame', lambda r:r['cadencePhases']['frames'].pop()),
        ('missing-actor', lambda r:r['cadencePhases']['frames'][4]['actors'].pop()),
        ('stale-pose', lambda r:r['cadencePhases']['frames'][4]['actors'][0].update(poseFrame=0, sampledTick=0)),
        ('wrong-refresh-count', lambda r:r['cadencePhases']['frames'][4].update(refreshed=100)),
        ('missing-gpu-batch', lambda r:r['cadencePhases']['batches'].pop(2)),
        ('changed-vertex-load', lambda r:r['cadencePhases']['batches'][2].update(vertices=1)),
        ('retained-live-process', lambda r:r['retirement']['alive'].append(1)),
        ('missing-original-negative', lambda r:r['negativeControls'].pop()),
        ('wrong-policy', lambda r:r['measurement']['profile'].update(cadencePolicy='synchronous/1')),
        ('unsafe-presentation', lambda r:r['rendererBefore']['attributes'].update(desynchronized=True)),
    ]:
        damaged = copy.deepcopy(b); mutate(damaged)
        try:
            analyze(a,damaged)
        except AssertionError:
            negatives.append(name)
        else:
            raise AssertionError('CORRUPTION_ACCEPTED:'+name)
    result.update(identity='n08-cadence-phases-analysis/1',negativeControls=negatives,
                  bindings={str(p):sha(p) for p in paths+[Path(__file__),ROOT/'docs/development/contracts/N08-CADENCE-PHASES.json']})
    output=BASE/'cadence-phases-analysis.json';output.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(output),**result),indent=2))
