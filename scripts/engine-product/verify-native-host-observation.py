"""Independently join ordinary host CPU, GPU, presentation and commit records.

Reuses the identity/raw timestamp/conservation assertions of the existing Player
window verifier. The host's bounded post-present clock replaces the debug trace.
"""
import copy
import hashlib
import json
import math
from pathlib import Path
import sys


def verify(data):
    assert data['kind'] in ['ai-game-player/native-host-observation', 'ai-game-player/window-smoke']
    assert data['failure'] is None and data['commitLedgerWorkerClosed']
    cpu, gpu, observation = (data[k] for k in ['completeFrameTimings', 'gpuFrameTimings', 'observation'])
    assert observation['limit'] == data['framesPresented'] == 4200 and not observation['overflow']
    assert cpu['status'] == gpu['status'] == 'MEASURED'
    assert cpu['pendingCallbacks'] == cpu['pendingCpuMs'] == cpu['discardedIntervals'] == 0
    assert not cpu['discards'] and cpu['unretainedUnsampled']['presentations'] == 0
    assert cpu['completedPresentations'] == gpu['capacity'] == gpu['queryPairs'] == 4200
    assert gpu['omittedSubmissions'] == 0 and gpu['scopeErrors'] == []
    assert gpu['readback'] == 'AFTER_WINDOW_LOOP'
    assert math.isfinite(gpu['timestampPeriodNs']) and gpu['timestampPeriodNs'] > 0
    rows, samples, presents = cpu['rows'], gpu['samples'], observation['presentationRows']
    assert len(rows) == len(samples) == len(presents) == 4200
    ids = set()
    for i, (row, sample, present) in enumerate(zip(rows, samples, presents)):
        assert row['presentation'] == i + 1 and row['sampled'] is True and row['capture'] is False
        identity = row['observation']
        assert identity == sample['observation'] and identity['id'] not in ids
        ids.add(identity['id'])
        assert identity['projectId'] == data['projectId']
        assert row['tick'] == identity['tick'] == present[0]
        assert row['source'] == identity['source'] and row['scopeEpoch'] == identity['scopeEpoch']
        assert row['deviceGeneration'] == sample['deviceGeneration'] == identity['deviceGeneration'] == 1
        assert row['hostCallbacks'] >= 1 and math.isfinite(row['hostCompletePresentationMs']) and row['hostCompletePresentationMs'] >= 0
        assert sample['presentSubmitted'] is True
        start, end = int(sample['rawStart']), int(sample['rawEnd'])
        assert 0 <= start <= end < 2**64
        duration = (end - start) * gpu['timestampPeriodNs'] / 1e6
        assert math.isfinite(sample['renderPassMs']) and abs(duration - sample['renderPassMs']) < 1e-9
        if i:
            assert present[0] >= presents[i - 1][0] and present[1] > presents[i - 1][1]
    assert sum(r['hostCallbacks'] for r in rows) == cpu['observedCallbacks']
    assert abs(sum(r['hostCompletePresentationMs'] for r in rows) - cpu['completedCpuMs']) < 1e-6
    assert abs(cpu['observedCpuMs'] - cpu['completedCpuMs']) < 1e-6 and cpu['discardedCpuMs'] == 0
    ledger = data['commitLedger']
    assert ledger['status'] == 'MEASURED' and ledger['failure'] is None and ledger['omitted'] == 0
    commits = ledger['commits']
    assert [r['tick'] for r in commits] == list(range(ledger['beforeTick'] + 1, ledger['afterTick'] + 1))
    times = {r['tick']: int(r['completedAtNs']) for r in commits}
    assert all(times[b['tick']] > times[a['tick']] for a, b in zip(commits, commits[1:]))
    assert ledger['beforeTick'] == 0 and ledger['afterTick'] >= 4200
    for row in rows:
        assert row['observation']['committedThrough'] >= row['tick']
    gaps = [(times[t] - times[t-1]) / 1e6 for t in range(601, 4201)]
    p95 = lambda values: sorted(values)[math.ceil(len(values) * .95) - 1]
    return dict(completeCpuP95Ms=p95([r['hostCompletePresentationMs'] for r in rows[600:]]),
                gpuMainRenderP95Ms=p95([r['renderPassMs'] for r in samples[600:]]),
                commitsPerSecond=3600 / ((times[4200] - times[600]) / 1e9),
                commitGapP95Ms=p95(gaps), commitGapMaxMs=max(gaps),
                matchedCpuGpuPresentationRows=4200, commitLedgerAfterTick=ledger['afterTick'])


if __name__ == '__main__':
    path = Path(sys.argv[1]).resolve()
    data = json.loads(path.read_text(encoding='utf-8'))
    trace_source = None
    if data['kind'] == 'ai-game-player/window-smoke':
        # Derived validation input only: original report and trace stay untouched.
        # The original Player window gate independently validates trace sequence,
        # frame identity, CLI rejection and coverage before this ledger check.
        trace_source = Path(sys.argv[2]).resolve()
        events = [json.loads(line) for line in trace_source.read_text(encoding='utf-8').splitlines() if line.startswith('{')]
        presentations = [e for e in events if e.get('stage') == 'present-submitted']
        data['observation'] = dict(limit=data['framesPresented'], overflow=False,
                                   presentationRows=[[e['tick'], e['atMicros']] for e in presentations])
        ended = [e for e in events if e.get('stage') == 'window-loop-ended']
        assert len(ended) == 1
        data['failure'] = ended[0]['details']['failure']
    result = verify(data)
    if '--require-drain' in sys.argv:
        retirement = data['frameProfileRetirement']
        assert retirement['status'] == 'DRAINED' and retirement['failure'] is None
        assert 0 <= retirement['elapsedMs'] < 1500
        assert retirement['afterTick'] >= retirement['beforeTick']
        result['frameProfileRetirement'] = retirement
    controls = {
        'missing-gpu-pair': lambda d: d['gpuFrameTimings']['samples'].pop(),
        'wrong-gpu-generation': lambda d: d['gpuFrameTimings']['samples'][0].update(deviceGeneration=2),
        'wrong-gpu-observation': lambda d: d['gpuFrameTimings']['samples'][0]['observation'].update(id='other'),
        'wrong-present-tick': lambda d: d['observation']['presentationRows'][0].__setitem__(0, -1),
        'nonmonotonic-present': lambda d: d['observation']['presentationRows'][1].__setitem__(1, 0),
        'bad-raw-timestamp': lambda d: d['gpuFrameTimings']['samples'][0].update(rawStart='-1'),
        'bad-gpu-duration': lambda d: d['gpuFrameTimings']['samples'][0].update(renderPassMs=-1),
        'cpu-work-dropped': lambda d: d['completeFrameTimings'].update(observedCpuMs=0),
        'pending-cpu-work': lambda d: d['completeFrameTimings'].update(pendingCallbacks=1),
        'invalid-commit-tail': lambda d: d['commitLedger'].update(status='INVALID', failure='STEP_FAILED'),
        'missing-commit': lambda d: d['commitLedger']['commits'].pop(600),
        'unclosed-worker': lambda d: d.update(commitLedgerWorkerClosed=False),
    }
    for name, corrupt in controls.items():
        candidate = copy.deepcopy(data)
        corrupt(candidate)
        try:
            verify(candidate)
        except (AssertionError, KeyError, ValueError, TypeError):
            continue
        raise AssertionError('NEGATIVE_CONTROL_ACCEPTED:' + name)
    sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
    result.update(status='PASS_JOINED_HOST_FRAME_RECORDS', path=str(path), sha256=sha(path),
                  method=dict(path=str(Path(__file__).resolve()), sha256=sha(Path(__file__))),
                  negativeControls=list(controls), qualification='SHORT_WINDOW_ONLY_NOT_SUSTAINED_60HZ')
    if trace_source:
        result['presentationTrace'] = dict(path=str(trace_source), sha256=sha(trace_source))
    out = path.with_suffix('.verified.json')
    out.write_text(json.dumps(result, indent=2), encoding='utf-8')
    print(json.dumps(result))
