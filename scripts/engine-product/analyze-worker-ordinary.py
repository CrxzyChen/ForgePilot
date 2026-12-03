"""Decide the frozen throughput gate from complete ordinary A/B windows."""
from pathlib import Path
import copy, hashlib, json, math
root = Path.cwd(); base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()

def measure(a, b):
    rates = []; fresh = []
    for index, r in enumerate([a, b]):
        assert r['status'] == 'PASS' and r['sourcePreserved']
        assert r['exit'] == dict(code=0, signal=None) and r['retirement'] == dict(checked=11, alive=[])
        assert len(r['negativeControls']) == len(set(r['negativeControls'])) == 12
        assert r['ledger']['report']['status'] == 'COMPLETE' and r['draws']['failedDraws'] == 0
        assert len(r['runningProcesses']['nativeIdentities']) == 1 and '--run-loop' in r['runningProcesses']['nativeIdentities'][0]['args']
        assert r['rendererBefore']['worker'] == bool(index)
        attributes = r['rendererBefore']['attributes']; assert attributes['preserveDrawingBuffer'] and not attributes['desynchronized']
        assert r['measurement']['drawCallbacks'] == 4200
        rows = r['draws']['frames']; assert len(rows) == 4200
        times = [v['drawStartMs'] for v in rows]
        assert all(math.isfinite(v) for v in times) and all(x < y for x, y in zip(times, times[1:]))
        seconds = (times[4199] - times[599]) / 1000
        rates.append(3600 / seconds); fresh.append(dict(frames=sum(not v['reusedPixels'] for v in rows[600:]), seconds=seconds))
        lives = r['workerAfterStop']; starts = [v for v in lives if v['phase'] == 'started']; ends = [v for v in lives if v['phase'] == 'retired']
        assert len(starts) == len(ends) == index
        assert all(not v['forced'] and v['reply']['resources']['bytes'] == 0 and v['reply']['images']['bytes'] == 0 for v in ends)
        assert all(any(e['epoch'] == s['epoch'] for e in ends) for s in starts)
    profiles = [{k: v for k, v in r['measurement']['profile'].items() if k not in ['rendererBackend', 'workerPreparation']} for r in [a, b]]
    assert profiles[0] == profiles[1] and profiles[0]['objects'] == 1198
    assert b['measurement']['profile']['workerPreparation'] == 'before-host-ack/1'
    gain = rates[1] / rates[0] - 1
    return dict(baselineSuccessfulCallbacksPerSecond=rates[0], candidateSuccessfulCallbacksPerSecond=rates[1], relativeGain=gain,
        freshPictures=[dict(**r, callbacksPerSecond=r['frames']/r['seconds']) for r in fresh], requiredGain=.05,
        decision='ELIGIBLE_FOR_INPUT_ABBA' if gain >= .05 else 'REJECT_ORDINARY_THROUGHPUT_REGRESSION',
        scope='3600 consecutive successful callbacks after 600 warmup, explicit reuse reported. Worker callback duration excludes Worker render work. Not physical presents or input latency.')

if __name__ == '__main__':
    paths = [base/'studio-engine-profile-prepared-BUaF6p/capture-xLh77t/result.json', base/'studio-engine-profile-prepared-W4PAnN/capture-Efs59A/result.json']
    a, b = map(read, paths); result = measure(a, b); rejected = []
    for name, mutate in [
        ('missing-frame', lambda r: r['draws']['frames'].pop()), ('reversed-time', lambda r: r['draws']['frames'][650].update(drawStartMs=0)),
        ('live-process', lambda r: r['retirement']['alive'].append(1)), ('missing-negative', lambda r: r['negativeControls'].pop()),
        ('unsafe-context', lambda r: r['rendererBefore']['attributes'].update(desynchronized=True)),
        ('forced-worker', lambda r: r['workerAfterStop'][-1].update(forced=True)),
        ('retained-resource', lambda r: r['workerAfterStop'][-1]['reply']['resources'].update(bytes=1)),
        ('wrong-workload', lambda r: r['measurement']['profile'].update(objects=1)),
    ]:
        damaged = copy.deepcopy(b); mutate(damaged)
        try: measure(a, damaged)
        except AssertionError: rejected.append(name)
        else: raise AssertionError('CORRUPTION_ACCEPTED:' + name)
    assert result['relativeGain'] < .05
    result.update(identity='n08-worker-ordinary-analysis/1', status='ANALYZED', ordinaryAdopted=False,
        inputQualification='NOT_RUN_WINDOW_BENEFIT_REJECTED', measurements=[a['measurement'], b['measurement']], negativeControls=rejected,
        hashes={str(p.resolve()): sha(p) for p in [Path(__file__), *paths, root/'docs/development/contracts/N08-WORKER-ORDINARY-EARLY-PREPARATION.json']})
    p = base/'worker-ordinary-analysis.json'; assert not p.exists(); p.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(p), decision=result['decision'], relativeGain=result['relativeGain'], rates=[result['baselineSuccessfulCallbacksPerSecond'], result['candidateSuccessfulCallbacksPerSecond']], negativeControls=len(rejected))))
