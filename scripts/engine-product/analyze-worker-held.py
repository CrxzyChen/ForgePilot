"""Evaluate the held-backbuffer candidate; cold failures remain separate evidence."""
from pathlib import Path
import copy, hashlib, json, math

root = Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def measure(a, b):
    rates, fresh = [], []
    for index, r in enumerate([a, b]):
        assert r['status'] == 'PASS' and r['sourcePreserved']
        assert r['exit'] == dict(code=0, signal=None)
        assert r['retirement'] == dict(checked=11, alive=[])
        assert len(r['negativeControls']) == len(set(r['negativeControls'])) == 12
        assert r['ledger']['report']['status'] == 'COMPLETE'
        assert r['draws']['failedDraws'] == 0
        assert len(r['runningProcesses']['nativeIdentities']) == 1
        assert '--run-loop' in r['runningProcesses']['nativeIdentities'][0]['args']
        assert r['rendererBefore']['worker'] == bool(index)
        attributes = r['rendererBefore']['attributes']
        assert attributes['preserveDrawingBuffer'] and not attributes['desynchronized']
        assert r['measurement']['drawCallbacks'] == 4200
        rows = r['draws']['frames']
        assert len(rows) == 4200
        times = [v['drawStartMs'] for v in rows]
        assert all(math.isfinite(v) for v in times)
        assert all(x < y for x, y in zip(times, times[1:]))
        seconds = (times[4199] - times[599]) / 1000
        rates.append(3600 / seconds)
        count = sum(not v['reusedPixels'] for v in rows[600:])
        fresh.append(dict(frames=count, seconds=seconds, callbacksPerSecond=count / seconds))
        lives = r['workerAfterStop']
        starts = [v for v in lives if v['phase'] == 'started']
        ends = [v for v in lives if v['phase'] == 'retired']
        assert len(starts) == len(ends) == index
        assert all(not v['forced'] and v['reply']['resources']['bytes'] == 0
                   and v['reply']['images']['bytes'] == 0 for v in ends)
        assert all(any(e['epoch'] == s['epoch'] for e in ends) for s in starts)
    profiles = [{k: v for k, v in r['measurement']['profile'].items()
                 if k not in ['rendererBackend', 'workerPreparation']} for r in [a, b]]
    assert profiles[0] == profiles[1] and profiles[0]['objects'] == 1198
    assert b['measurement']['profile']['workerPreparation'] == 'draw-before-host-ack/1'
    held = b['workerAfterStop'][-1]['reply']['heldPresentation']
    assert held['heldPictures'] > 0 and held['heldTransfers'] > 0
    assert 0 <= held['heldPictures'] - held['heldTransfers'] <= 1
    assert 0 <= held['heldPixelBytes'] <= 1280 * 720 * 4
    gain = rates[1] / rates[0] - 1
    return dict(baselineSuccessfulCallbacksPerSecond=rates[0],
                candidateSuccessfulCallbacksPerSecond=rates[1], relativeGain=gain,
                freshPictures=fresh, requiredGain=.05, held=held,
                decision='ELIGIBLE_FOR_INPUT_ABBA' if gain >= .05 else 'REJECT_INSUFFICIENT_THROUGHPUT_BENEFIT',
                scope='3600 consecutive successful callbacks after 600 warmup. Worker CPU callback excludes rendering. Not physical presents. Held pixel bytes are logical payload, not driver allocation.')


if __name__ == '__main__':
    paths = [base / 'studio-engine-profile-prepared-hscGDg/capture-LD7Ple/result.json',
             base / 'studio-engine-profile-prepared-FLU6sh/capture-XuJwuF/result.json']
    a, b = map(read, paths)
    result = measure(a, b)
    rejected = []
    for name, mutate in [
        ('missing-frame', lambda r: r['draws']['frames'].pop()),
        ('reversed-time', lambda r: r['draws']['frames'][650].update(drawStartMs=0)),
        ('live-process', lambda r: r['retirement']['alive'].append(1)),
        ('missing-negative', lambda r: r['negativeControls'].pop()),
        ('unsafe-context', lambda r: r['rendererBefore']['attributes'].update(desynchronized=True)),
        ('forced-worker', lambda r: r['workerAfterStop'][-1].update(forced=True)),
        ('retained-resource', lambda r: r['workerAfterStop'][-1]['reply']['resources'].update(bytes=1)),
        ('wrong-workload', lambda r: r['measurement']['profile'].update(objects=1)),
        ('wrong-capability', lambda r: r['measurement']['profile'].update(workerPreparation='before-host-ack/1')),
        ('never-held', lambda r: r['workerAfterStop'][-1]['reply']['heldPresentation'].update(heldPictures=0)),
        ('lost-held-pictures', lambda r: r['workerAfterStop'][-1]['reply']['heldPresentation'].update(heldTransfers=1)),
        ('unbounded-held-payload', lambda r: r['workerAfterStop'][-1]['reply']['heldPresentation'].update(heldPixelBytes=1280*720*4+1)),
    ]:
        damaged = copy.deepcopy(b)
        mutate(damaged)
        try:
            measure(a, damaged)
        except AssertionError:
            rejected.append(name)
        else:
            raise AssertionError('CORRUPTION_ACCEPTED:' + name)
    assert result['relativeGain'] < .05
    cold_paths = [base / 'studio-engine-profile-prepared-FLU6sh/capture-CDs4gd/result.json',
                  base / 'studio-engine-profile-prepared-FLU6sh/capture-xjSWvZ/result.json']
    failed, diagnostic = map(read, cold_paths)
    assert failed['status'] == 'FAIL' and 'ENGINE_PROFILE_COLD_RENDER_NOT_READY' in failed['error']
    assert 'COLD_DIAGNOSTIC_COMPLETE_NO_TIMING' in diagnostic['error'] and diagnostic['coldDiagnostic']['ready']
    result.update(identity='n08-worker-held-analysis/1', status='ANALYZED', ordinaryAdopted=False,
                  inputQualification='NOT_RUN_WINDOW_BENEFIT_REJECTED',
                  coldStart='INTERMITTENT_FAILURE_UNRESOLVED_NOT_A_PERFORMANCE_SAMPLE',
                  measurements=[a['measurement'], b['measurement']], negativeControls=rejected,
                  hashes={str(p.resolve()): sha(p) for p in [Path(__file__), *paths, *cold_paths,
                          root/'docs/development/contracts/N08-WORKER-HELD-BACKBUFFER.json']})
    output = base / 'worker-held-analysis.json'
    assert not output.exists()
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(output), decision=result['decision'], gain=result['relativeGain'],
                          rates=[result['baselineSuccessfulCallbacksPerSecond'], result['candidateSuccessfulCallbacksPerSecond']],
                          negativeControls=len(rejected))))
