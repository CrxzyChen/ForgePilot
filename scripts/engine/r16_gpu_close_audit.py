"""Independent raw timestamp/CPU/present association audit; no ordinal join."""
import ast
import copy
import math
from pathlib import Path


def original_profile_audit():
    path = Path('scripts/engine/check-r16-player-frame-observation-window-evidence.py')
    nodes = ast.parse(path.read_text(encoding='utf8')).body
    node = next(n for n in nodes if isinstance(n, ast.FunctionDef) and n.name == 'validate_profile')
    scope = {'math': math}
    exec(compile(ast.Module(body=[node], type_ignores=[]), str(path), 'exec'), scope)
    return scope['validate_profile']


def audit(raw, enabled, project_id):
    ended = [r for r in raw['trace'] if r['stage'] == 'window-loop-ended']
    assert len(ended) == 1, 'TERMINAL_EVENT'
    details = ended[0]['details']
    cpu = details['completeFrameTimings']
    original_profile_audit()(cpu, enabled)
    events = [r for r in raw['trace'] if r['stage'] == 'present-submitted']
    if not enabled:
        assert 'gpuFrameTimings' not in details, 'DEFAULT_GPU_PROFILE_PRESENT'
        assert all('observation' not in r['details'] for r in events), 'DEFAULT_IDENTITY_PRESENT'
        return dict(enabled=False, presentations=len(events))
    gpu = details['gpuFrameTimings']
    assert gpu['version'] == 'player-gpu-frame-profile/2' and gpu['status'] == 'MEASURED', 'GPU_NOT_COMPLETE'
    assert gpu['readback'] == 'AFTER_WINDOW_LOOP' and not gpu.get('lostSegments'), 'LOST_SEGMENTS'
    assert gpu['omittedSubmissions'] == 0 and gpu['capacity'] == 3600, 'CAPACITY'
    assert isinstance(gpu['observerMs'], (int, float)) and math.isfinite(gpu['observerMs']) and gpu['observerMs'] >= 0
    period = gpu['timestampPeriodNs']
    assert isinstance(period, (int, float)) and math.isfinite(period) and period > 0, 'PERIOD'
    samples = gpu['samples']
    assert 0 < len(samples) == gpu['queryPairs'] < 3600, 'QUERY_COVERAGE'
    assert cpu['unretainedUnsampled']['presentations'] == 0, 'CPU_SELECTION_INCOMPLETE'

    def index(rows, observation):
        indexed = {}
        for row in rows:
            item = observation(row)
            assert isinstance(item, dict), 'MISSING_IDENTITY'
            identity = item['id']
            assert isinstance(identity, str) and identity and identity not in indexed, 'DUPLICATE_IDENTITY'
            assert item['projectId'] == project_id, 'SOURCE_PROJECT'
            assert type(item['deviceGeneration']) is int and item['deviceGeneration'] >= 1, 'GENERATION'
            assert type(item['scopeEpoch']) is int and item['scopeEpoch'] >= 1, 'SOURCE_SCOPE'
            indexed[identity] = row
        return indexed

    by_cpu = index(cpu['rows'], lambda r: r['observation'])
    by_event = index(events, lambda r: r['details']['observation'])
    by_gpu = index(samples, lambda r: r['observation'])
    assert by_cpu.keys() == by_event.keys() == by_gpu.keys(), 'EXACT_IDENTITY_COVERAGE'
    durations = []
    previous = None
    for sample in samples:
        observation = sample['observation']
        cpu_row, event = by_cpu[observation['id']], by_event[observation['id']]
        assert sample['presentSubmitted'] is True, 'UNPRESENTED_SUBMISSION'
        assert observation == cpu_row['observation'] == event['details']['observation'], 'CAUSAL_IDENTITY'
        assert sample['deviceGeneration'] == observation['deviceGeneration'] == cpu_row['deviceGeneration'], 'GENERATION'
        assert observation['scopeEpoch'] == cpu_row['scopeEpoch'] and observation['source'] == cpu_row['source'], 'SOURCE_SCOPE'
        assert observation['tick'] == cpu_row['tick'] == event['tick'], 'TICK'
        start, end = sample['rawStart'], sample['rawEnd']
        assert isinstance(start, str) and isinstance(end, str) and start.isdecimal() and end.isdecimal(), 'RAW_DEVICE_BITS'
        start, end = int(start), int(end)
        assert 0 <= start <= end <= 2**64-1, 'TIMESTAMP_ORDER'
        if previous is not None:
            assert start >= previous, 'SUBMISSION_TIMESTAMP_ORDER'
        previous = end
        ms = (end-start)*period/1_000_000
        assert math.isfinite(ms) and math.isclose(ms, sample['renderPassMs'], rel_tol=1e-12, abs_tol=1e-12), 'DURATION'
        durations.append(ms)
    # Readback is included in this original receipt; never subtract observerMs.
    close = raw['close']['close']['completedMs']
    assert 0 <= close <= 2000 and gpu['observerMs'] <= close, 'CLOSE_INCLUDES_OBSERVER'
    return dict(enabled=True, associatedPresentations=len(samples), gpuMaxMs=max(durations),
                gpuP95Ms=sorted(durations)[math.ceil(len(durations)*.95)-1],
                observerMs=gpu['observerMs'], closeMs=close)


def corruptions_rejected(raw, project_id):
    def gpu(r):
        return next(e for e in r['trace'] if e['stage'] == 'window-loop-ended')['details']['gpuFrameTimings']
    def sample(r):
        return gpu(r)['samples'][0]
    mutations = {
        'missing-id': lambda r: sample(r)['observation'].pop('id'),
        'duplicate-id': lambda r: gpu(r)['samples'][1]['observation'].update(id=sample(r)['observation']['id']),
        'wrong-generation': lambda r: sample(r).update(deviceGeneration=999),
        'wrong-source': lambda r: sample(r)['observation'].update(projectId='wrong'),
        'unmatched-query': lambda r: gpu(r)['samples'].pop(),
        'unpresented': lambda r: sample(r).update(presentSubmitted=False),
        'zero-period': lambda r: gpu(r).update(timestampPeriodNs=0),
        'nonfinite-period': lambda r: gpu(r).update(timestampPeriodNs=float('nan')),
        'reversed-timestamps': lambda r: sample(r).update(rawStart=str(int(sample(r)['rawEnd'])+1)),
        'missing-readback': lambda r: sample(r).update(rawEnd=None),
        'lost-segment': lambda r: gpu(r).update(lostSegments=[{'status':'INCOMPLETE'}]),
        'capacity': lambda r: gpu(r).update(omittedSubmissions=1),
        'wrong-duration': lambda r: sample(r).update(renderPassMs=sample(r)['renderPassMs']+1),
        'false-measured': lambda r: gpu(r).update(status='INCOMPLETE'),
    }
    passed = []
    for label, change in mutations.items():
        modified = copy.deepcopy(raw)
        change(modified)
        try:
            audit(modified, True, project_id)
        except (AssertionError, KeyError, TypeError):
            passed.append(label)
        else:
            raise AssertionError('CORRUPTION_ACCEPTED:' + label)
    return passed
