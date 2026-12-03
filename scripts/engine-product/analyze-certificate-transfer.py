"""Separate exact algebra, local GPU ranges, and ordinary throughput evidence."""
from pathlib import Path
import copy, hashlib, json, math, statistics

root = Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def measure(a, b):
    rows = []
    for index, r in enumerate([a, b]):
        assert r['status'] == 'PASS' and r['sourcePreserved']
        assert r['exit'] == dict(code=0, signal=None) and r['retirement'] == dict(checked=11, alive=[])
        assert len(r['negativeControls']) == len(set(r['negativeControls'])) == 12
        assert r['ledger']['report']['status'] == 'COMPLETE' and r['draws']['failedDraws'] == 0
        assert len(r['runningProcesses']['nativeIdentities']) == 1
        assert '--run-loop' in r['runningProcesses']['nativeIdentities'][0]['args']
        assert not r['rendererBefore']['worker'] and not r['workerAfterStop']
        attr = r['rendererBefore']['attributes']
        assert attr['preserveDrawingBuffer'] and not attr['desynchronized']
        assert r['measurement']['profile']['certificateTransfer'] == ['pixel-unpack/1', 'integer-raster/1'][index]
        assert r['measurement']['drawCallbacks'] == 4200
        frames = r['draws']['frames']
        assert len(frames) == 4200
        times = [v['drawStartMs'] for v in frames]
        assert all(math.isfinite(v) for v in times)
        assert all(x < y for x, y in zip(times, times[1:]))
        seconds = (times[4199] - times[599]) / 1000
        fresh = sum(not v['reusedPixels'] for v in frames[600:])
        rows.append(dict(seconds=seconds, successfulCallbacksPerSecond=3600 / seconds,
                         freshPictures=fresh, freshPicturesPerSecond=fresh / seconds))
    profiles = [{k: v for k, v in r['measurement']['profile'].items() if k != 'certificateTransfer'} for r in [a, b]]
    assert profiles[0] == profiles[1] and profiles[0]['objects'] == 1198
    gain = rows[1]['successfulCallbacksPerSecond'] / rows[0]['successfulCallbacksPerSecond'] - 1
    return dict(windows=rows, relativeGain=gain, requiredGain=.05,
                decision='ELIGIBLE_FOR_INPUT_ABBA' if gain >= .05 else 'DO_NOT_PROMOTE_ORDINARY_BENEFIT_BELOW_THRESHOLD')


def stages(rows):
    assert len(rows) == 30
    names = ['skin', 'transfer', 'raster', 'pack']
    for i, row in enumerate(rows):
        assert row['pair'] == i and list(row['stages']) == names
        assert all(math.isfinite(v) and v >= 0 for v in row['stages'].values())
    result = {}
    for name in names:
        values = sorted(r['stages'][name] for r in rows)
        result[name] = dict(mean=statistics.mean(values), p50=statistics.median(values), p95=values[28], maximum=values[-1])
    total = sum(r['mean'] for r in result.values())
    assert total > 0
    return dict(milliseconds=result, totalRangeMean=total, transferFraction=result['transfer']['mean'] / total)


if __name__ == '__main__':
    paths = [base / 'studio-engine-profile-prepared-KFmkXa/capture-qAgHoH/result.json',
             base / 'studio-engine-profile-prepared-CiRYlb/capture-cR37Oj/result.json']
    a, b = map(read, paths)
    result = measure(a, b)
    negative = []
    for name, mutate in [
        ('missing-frame', lambda r: r['draws']['frames'].pop()),
        ('reversed-time', lambda r: r['draws']['frames'][650].update(drawStartMs=0)),
        ('live-process', lambda r: r['retirement']['alive'].append(1)),
        ('missing-negative', lambda r: r['negativeControls'].pop()),
        ('unsafe-context', lambda r: r['rendererBefore']['attributes'].update(desynchronized=True)),
        ('wrong-renderer', lambda r: r['rendererBefore'].update(worker=True)),
        ('wrong-workload', lambda r: r['measurement']['profile'].update(objects=1)),
        ('wrong-mechanism', lambda r: r['measurement']['profile'].update(certificateTransfer='other')),
    ]:
        damaged = copy.deepcopy(b)
        mutate(damaged)
        try:
            measure(a, damaged)
        except AssertionError:
            negative.append(name)
        else:
            raise AssertionError('CORRUPTION_ACCEPTED:' + name)
    gate_paths = [root/'artifacts/engine-functional/N08'/p/'result.json' for p in [
        'certificate-square-local/run-iuQ4RE', 'certificate-gpu-stages/run-6AG6ew',
        'certificate-raster-transfer-local/run-BuQzvN']]
    gates = list(map(read, gate_paths))
    assert all(g['status'] == 'PASS' and not g['failures'] and not g['skips'] and not g['changedInputs'] for g in gates)
    square, ranges, local = [g['cases'][0]['details'] for g in gates]
    assert square['squareMath']['vectors'] == 459724 and square['decision'] == 'DO_NOT_PROMOTE'
    assert local['decision'] == 'ELIGIBLE_FOR_INTEGRATION_VALIDATION' and local['reduction'] >= .10
    assert local['timing']['candidate']['totalMs']['p95'] <= local['timing']['original']['totalMs']['p95']
    stage_result = stages(ranges['stageRows'])
    stage_negatives = []
    for name, mutate in [
        ('missing-row', lambda r: r.pop()),
        ('duplicate-pair', lambda r: r[1].update(pair=0)),
        ('missing-stage', lambda r: r[0]['stages'].pop('transfer')),
        ('unknown-stage', lambda r: r[0]['stages'].update(other=0)),
        ('negative-stage', lambda r: r[0]['stages'].update(pack=-1)),
        ('nonfinite-stage', lambda r: r[0]['stages'].update(skin=math.nan)),
    ]:
        damaged = copy.deepcopy(ranges['stageRows'])
        mutate(damaged)
        try:
            stages(damaged)
        except AssertionError:
            stage_negatives.append(name)
        else:
            raise AssertionError('STAGE_CORRUPTION_ACCEPTED:' + name)
    assert result['relativeGain'] < .05
    result.update(identity='n08-certificate-transfer-analysis/1', ordinaryAdopted=False,
                  qualification='NOT_RUN', inputQualification='NOT_RUN_WINDOW_BENEFIT_REJECTED',
                  gpuStages=stage_result, stageNegativeControls=stage_negatives, negativeControls=negative,
                  squareLocalDecision=square['decision'], rasterLocalReduction=local['reduction'],
                  limitations=['Local GPU query ranges include helper commands and possible submission gaps; not pure shader self time or device utilization.',
                               'Local128part workload is not full Studio and does not replace its ordinary A/B result.',
                               'Successful callbacks include explicit retained-picture reuse; fresh-picture rate is also reported. Neither is physical display FPS.',
                               'No new input, Player, DPI, long-term or full N08 performance qualification.'],
                  hashes={str(p): sha(p) for p in [Path(__file__).resolve(), *paths, *gate_paths,
                          root/'docs/development/contracts/N08-CERTIFICATE-RASTER-TRANSFER-INTEGRATION.json']})
    output = base / 'certificate-transfer-analysis.json'
    assert not output.exists()
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(output), decision=result['decision'], gain=result['relativeGain'],
                         windows=result['windows'], transferFraction=stage_result['transferFraction'],
                         negatives=len(negative) + len(stage_negatives))))
