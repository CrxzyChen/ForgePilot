"""Triage existing long-run samples; this is not a frame-time qualification."""
import hashlib
import json
import math
from pathlib import Path
import statistics
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CASES = [
    ('2d', 'run-FeAMLI', 'verified-8bniz_8s'),
    ('3d', 'run-TjiC4r', 'verified-ugyxzizm'),
    ('mixed', 'run-xSEwT4', 'verified-7bt8nz67'),
]


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def analyze(samples, events):
    intervals, excluded = [], []
    for index, (a, b) in enumerate(zip(samples, samples[1:])):
        start, end = a['elapsedMs'], b['elapsedMs']
        assert all(isinstance(t, (int, float)) and math.isfinite(t)
                   for t in (start, end)), 'INVALID_TIME'
        assert end > start, 'NON_MONOTONIC_TIME'
        reasons = []
        if a['label'] != 'interval' or b['label'] != 'interval':
            reasons.append('event-or-boundary-sample')
        if any(a['state'][k] != b['state'][k]
               for k in ('sessionId', 'generation', 'executionRevision')):
            reasons.append('owner-or-revision-changed')
        if any(s['state']['status'] != 'running' for s in (a, b)):
            reasons.append('not-continuously-running')
        if any(e['startedMs'] < end and e['completedMs'] > start for e in events):
            reasons.append('invalidation-overlap')
        if reasons:
            excluded.append({'from': index, 'to': index + 1, 'reasons': reasons})
            continue
        ticks = b['state']['tick'] - a['state']['tick']
        assert ticks > 0, 'NO_COMMITTED_TICK_PROGRESS'
        intervals.append({
            'from': index, 'to': index + 1, 'startMs': start, 'endMs': end,
            'sessionId': a['state']['sessionId'],
            'generation': a['state']['generation'],
            'executionRevision': a['state']['executionRevision'],
            'committedTicks': ticks, 'ticksPerSecond': ticks * 1000 / (end - start),
        })
    assert intervals, 'NO_CONTINUOUS_INTERVALS'
    assert len(intervals) + len(excluded) == len(samples) - 1
    values = [r['ticksPerSecond'] for r in intervals]
    return {
        'intervals': intervals, 'excludedPairs': excluded,
        'summary': {
            'continuousIntervals': len(intervals),
            'minimumTicksPerSecond': min(values),
            'medianTicksPerSecond': statistics.median(values),
            'maximumTicksPerSecond': max(values),
            'overBudgetDiagnosticSamples': sum(
                any(d['code'] == 'NATIVE_ADVANCE_OVER_BUDGET'
                    for d in s['state'].get('diagnostics', [])) for s in samples),
            'totalSamples': len(samples),
        },
    }


def controls():
    def row(t, tick, **state):
        return {'label': 'interval', 'elapsedMs': t, 'state': {
            'status': 'running', 'sessionId': 'control', 'generation': 1,
            'executionRevision': 'control', 'tick': tick, **state}}
    sample = [row(0, 0), row(30000, 1800)]
    assert analyze(sample, [])['summary']['medianTicksPerSecond'] == 60
    passed = ['known-rate-positive']
    for name, rows, events, expected in [
        ('time-reversal', [row(30, 1), row(20, 2)], [], 'NON_MONOTONIC_TIME'),
        ('tick-reversal', [row(0, 2), row(30, 1)], [], 'NO_COMMITTED_TICK_PROGRESS'),
        ('owner-reset', [row(0, 1800), row(30000, 1, sessionId='new')], [], 'NO_CONTINUOUS_INTERVALS'),
        ('event-overlap', sample, [{'startedMs': 100, 'completedMs': 200}], 'NO_CONTINUOUS_INTERVALS'),
    ]:
        try:
            analyze(rows, events)
        except AssertionError as error:
            assert str(error) == expected
        else:
            raise AssertionError('CONTROL_NOT_REJECTED: ' + name)
        passed.append(name)
    return passed


def main():
    base = ROOT / 'artifacts/engine-functional/r18-workbench-long-run'
    bindings = {str(Path(__file__).resolve()): sha(Path(__file__))}
    rows = []
    for preset, run, verified in CASES:
        receipt_path = base / verified / 'record.json'
        receipt = json.loads(receipt_path.read_text(encoding='utf-8'))
        assert not receipt['failures'] and not receipt['skips']
        bindings[str(receipt_path)] = sha(receipt_path)
        paths = [base / run / 'observations.json', base / run / preset / 'samples.jsonl']
        for path in paths:
            digest = sha(path)
            assert receipt['bindings'][str(path)] == digest, 'RAW_BINDING_CHANGED'
            bindings[str(path)] = digest
        raw = json.loads(paths[0].read_text(encoding='utf-8'))
        original = next(r for r in raw['rows'] if r['preset'] == preset)
        assert original['status'] == 'PASS'
        assert all(e['status'] == 'PASS' for e in original['events'])
        samples = [json.loads(line) for line in paths[1].read_text(encoding='utf-8').splitlines()]
        assert len(samples) == original['samples']
        rows.append({'preset': preset, **analyze(samples, original['events'])})
    output = ROOT / 'artifacts/engine-functional/r18-studio-progress-triage'
    output.mkdir(exist_ok=True)
    folder = Path(tempfile.mkdtemp(prefix='review-', dir=output))
    result = {
        'identity': 'r18-studio-progress-triage/1',
        'status': 'EXISTING_EXECUTION_DIAGNOSTIC',
        'originalCases': ['P91-02-C1', 'P91-02-C3'],
        'qualification': 'NOT_RUN', 'formalAdmission': False,
        'newExecutions': 0, 'productSourceChanged': False,
        'bindings': bindings, 'rows': rows, 'controls': controls(),
        'limits': [
            'Rates are committed simulation ticks per wall-clock interval, not rendered FPS or frame percentiles.',
            'Samples are sequential state queries, not exact Tick timestamps; retain observation and scheduling cost.',
            'Studio development build and smaller game viewport do not establish current Release 720p qualification.',
            'Diagnostic counts are sampled states, not counts of slow frames or all slow ticks.',
            'No root cause or memory leak is established; no historical result is reclassified.',
        ],
        'nextAction': 'Localize native advance, UI publication and scheduling cost on the ordinary Studio path with bounded phase observation; preserve authoritative Tick order, scene scale and existing long-run evidence. Do not repeat six long runs to locate the defect.',
    }
    path = folder / 'record.json'
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'path': str(path), 'sha256': sha(path),
                      'rows': [{'preset': r['preset'], **r['summary']} for r in rows],
                      'controls': result['controls']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
