"""Recompute frozen Runtime-only measurements from every raw reply and OS sample."""
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile
import traceback

source = Path(sys.argv[1])
base = Path('artifacts/engine-functional/r16-runtime-process-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-runtime-process-evidence/1', 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'scope': 'Runtime child only. Not window/endpoint/native-layout/parent CPU or round qualification.',
          'cases': [], 'hashes': {}}


def digest(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


try:
    receipt = json.loads(source.read_text(encoding='utf-8'))
    assert receipt['status'] == 'PASS' and not receipt['failures'] and not receipt['skips'] and not receipt['changedInputs']
    assert receipt['qualification'] == 'NOT_RUN'
    report['hashes'] = {**receipt['hashes'], **receipt['artifactHashes']}
    for p, expected in report['hashes'].items():
        assert digest(p) == expected, 'CHANGED_INPUT: ' + p
    report['hashes'][str(source)] = digest(source)
    report['hashes'][__file__] = digest(__file__)
    artifact_paths = {Path(p).resolve() for p in receipt['artifactHashes']}
    root = next(p.parent for p in artifact_paths if p.name == 'measurements.json')

    def read(name):
        p = root / name
        assert p.resolve() in artifact_paths, 'RAW_INPUT_NOT_BOUND: ' + name
        return json.loads(p.read_text(encoding='utf-8'))

    contract = json.loads(Path('docs/design/R16-MEASUREMENT-CONTRACT.json').read_text(encoding='utf-8'))
    assert read('hardware.json')['id'] == contract['reference']['id']
    report['cases'].append({'id': 'current-source-binary-artifacts-reference-identity', 'status': 'PASS'})
    expected_matrix = {(b, r, o) for b in [1, 4, 8] for r in [0, 1, 2] for o in [False, True]}
    details = [c['details'] for c in receipt['cases']]
    assert len(details) == 18 and all(c['status'] == 'PASS' for c in receipt['cases'])
    assert {(d['batch'], d['repetition'], d['observed']) for d in details} == expected_matrix
    assert len({(d['pid'], d['birth']) for d in details}) == 18
    assert read('measurements.json') == details
    ticks, measured_timings, replies = 0, 0, 0
    checkpoint_text = None
    final_state = None
    results = []
    cold_snapshots = set()
    for d in details:
        name, batch, observed = d['name'], d['batch'], d['observed']
        path = root / (name + '.jsonl')
        assert path.resolve() in artifact_paths
        raw = [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines()]
        assert len(raw) == 720 // batch
        assert len({(r['session'], r['revision']) for r in raw}) == 1
        timings = []
        snapshots = set()
        for i, r in enumerate(raw):
            assert r['failure'] is None and r['start_tick'] == i * batch and r['next_tick'] == (i + 1) * batch
            assert len(r['ticks']) == batch and r['work']['module_compilations'] == 1
            if observed:
                assert not r['world_work']['overflowed']
                snapshots.add(r['world_work']['full_world_snapshots'])
                records = r['timing']['records']
                assert [v['tick'] for v in records] == list(range(i * batch, (i + 1) * batch))
                assert all(v['committed'] and math.isfinite(v['elapsed_ms']) and v['elapsed_ms'] >= 0 for v in records)
                if i * batch >= 120:
                    timings += [v['elapsed_ms'] for v in records]
            else:
                assert 'timing' not in r and 'world_work' not in r
        if observed:
            assert len(snapshots) == 1, 'HOT_FULL_WORLD_SNAPSHOT'
            cold_snapshots |= snapshots
        assert len(timings) == (600 if observed else 0)
        ticks += 720
        measured_timings += len(timings)
        replies += len(raw)
        metrics = read(name + '-raw-metrics.json')
        assert metrics['timings'] == timings
        memory = metrics['memory']
        assert [m['tick'] for m in memory] == [0, 120, 240, 360, 480, 600, 720]
        for m in memory:
            row, tree = m['row'], m['tree']
            assert row['pid'] == d['pid'] and row['birthFileTime100ns'] == d['birth']
            assert tree['rootBirth'] == d['birth'] and tree['status'] == row['status'] == 'MEASURED'
            assert next(p for p in tree['processes'] if p['pid'] == d['pid']) == row
            assert int(tree['beforeUnixNs']) <= int(tree['afterUnixNs'])
        assert all(b['row']['cpuMs'] >= a['row']['cpuMs'] for a, b in zip(memory, memory[1:]))
        warm, end = memory[1]['row'], memory[-1]['row']
        p95 = sorted(timings)[math.ceil(len(timings) * .95) - 1] if observed else None
        p99 = sorted(timings)[math.ceil(len(timings) * .99) - 1] if observed else None
        values = {'coldReadyMs': metrics['coldReadyMs'], 'closeMs': metrics['closeMs'],
                  'meanProcessCpuMsPerTick': (end['cpuMs'] - warm['cpuMs']) / 600,
                  'runtimePeakRssMiB': max(m['row']['peakRssBytes'] for m in memory) / 1048576,
                  'warmRssGrowthMiB': max(m['row']['rssBytes'] - warm['rssBytes'] for m in memory[1:]) / 1048576,
                  'simulationP95Ms': p95, 'simulationP99Ms': p99}
        limits = {**contract['budgets'], 'coldReadyMs': contract['budgets']['coldReadyMaxMs'],
                  'closeMs': contract['budgets']['closeMaxMs']}
        for k, value in values.items():
            assert value == d[k]
            assert value is None or (math.isfinite(value) and 0 <= value <= limits[k]), 'RAW_BUDGET_FAILURE: ' + name + ':' + k
        saved = read(name + '-save/final.json')
        # Match JS compact checksum encoding; this envelope is ordinary UTF-8 JSON.
        envelope_input = json.dumps([1, saved['gameId'], saved['dataVersion'], saved['payload']], ensure_ascii=False, separators=(',', ':'))
        assert hashlib.sha256(envelope_input.encode('utf-8')).hexdigest() == saved['sha256']
        payload = json.loads(saved['payload'])
        assert payload['version'] == 'native-persistent-save/1'
        if checkpoint_text is None:
            checkpoint_text = payload['checkpointJson']
        else:
            assert checkpoint_text == payload['checkpointJson'], 'EXACT_CHECKPOINT_TEXT_DIFFERS'
        final = read(name + '-final-state.json')
        assert final['sourceBefore'] == final['sourceAfter']
        state = {k: final[k] for k in ['checkpoint', 'audio', 'ui']}
        assert state['checkpoint'] == json.loads(payload['checkpointJson'])
        assert state['checkpoint']['tick'] == 720 and state['checkpoint']['state']['random'] == 1601
        assert len(state['audio']['voices']) == 32 and all(v['active'] and v['state']['playing'] for v in state['audio']['voices'])
        assert len(state['ui']) == 200
        if final_state is None:
            final_state = state
        else:
            assert final_state == state
        closed = read(name + '-close.json')
        assert (closed['pid'], closed['birth']) == (d['pid'], d['birth'])
        assert closed['observation'] is None and all(v == 0 for v in closed['transport'].values())
        assert closed['processAfterClose']['rootBirth'] is None and closed['processAfterClose']['processes'] == []
        exit_probe = closed['processAfterClose']
        assert exit_probe['version'] == 'r16-process-absence/1' and exit_probe['status'] == 'ABSENT'
        assert (exit_probe['rootPid'], exit_probe['expectedBirth']) == (d['pid'], d['birth'])
        assert int(exit_probe['beforeUnixNs']) <= int(exit_probe['afterUnixNs'])
        raw_exit = read('process-exit-' + str(d['pid']) + '-' + d['birth'] + '.json')
        assert raw_exit['exit'] == 0 and not raw_exit['stderr'] and 'error' not in raw_exit
        assert json.loads(raw_exit['stdout']) == exit_probe
        assert closed['closeMs'] == metrics['closeMs']
        results.append(values)
    report['cases'].append({'id': 'full18-session-raw-batch-and-timing-coverage', 'status': 'PASS',
                            'sessions': 18, 'ticks': ticks, 'rawReplies': replies, 'measuredTimingRecords': measured_timings})
    report['cases'].append({'id': 'all-frozen-runtime-budgets-recomputed', 'status': 'PASS',
                            'maxima': {k: max(r[k] for r in results if r[k] is not None) for k in results[0]},
                            'cpuCaveat': 'GetProcessTimes deltas are quantized OS accounting. Zero delta is not zero CPU cost.',
                            'rssCaveat': 'Warm growth sampled every120Ticks; process peak is the OS lifetime peak through the final pre-checkpoint observation.'})
    report['cases'].append({'id': 'complete-checkpoint-text-and-audio-ui-state-equivalence', 'status': 'PASS',
                            'normalization': 'NONE', 'voices': 32, 'boundUiStates': 200})
    report['cases'].append({'id': 'no-hot-source-or-world-rebuild-and-all-processes-retired', 'status': 'PASS',
                            'coldSnapshotCounterValues': sorted(cold_snapshots), 'hotSnapshotIncrements': 0,
                            'closedSessions': 18, 'closeObservationScope': 'Empty OS process inventory proves absence; NOT_RUN numeric metrics after process exit are not accepted RSS samples.'})
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
