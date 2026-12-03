"""Validate existing GPU queries alongside all120 ordinary inputs; no clock subtraction."""
import copy
import hashlib
import json
import math
import pathlib
import statistics
import sys


def sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


def finite(value):
    return isinstance(value, (int, float)) and math.isfinite(value)


def stats(values):
    a = sorted(values)
    return dict(samples=len(a), p50=statistics.median(a), p95=a[math.ceil(len(a)*.95)-1], maximum=a[-1]) if a else dict(samples=0)


def validate(trace, require_main):
    assert trace['overflow'] == 0
    gpu = trace['gpu']
    assert gpu['version'] == 'n08-controller-gpu-timeline/1' and gpu['status'] == 'MEASURED'
    assert not gpu['errors'] and gpu['live'] == 0
    assert gpu['created'] == gpu['deleted'] == len(gpu['rows']) and 0 < len(gpu['rows']) <= 1024
    created = {r[2]:r[1] for r in trace['rows'] if r[0] == 1}
    starts = {r[2]:r[1] for r in trace['rows'] if r[0] == 3}
    ended = {r[2]:r[1] for r in trace['rows'] if r[0] == 4}
    assert len(created) == trace['candidates']
    seen, measured, pairs, pending, unmatched = set(), [], [], [], []
    for index, row in enumerate(gpu['rows']):
        assert row['ordinal'] == index+1 and row['status'] in ('MEASURED', 'PENDING', 'CANCELED', 'ACTIVE')
        assert all(isinstance(row[k], int) and row[k] > 0 for k in ['outputs', 'chunks', 'outputBytes', 'firstGatherBytes'])
        assert row['chunks'] == 1 and row['firstGatherBytes'] == row['outputBytes']
        assert finite(row['beginMs']) and finite(row['endMs']) and 0 <= row['beginMs'] <= row['endMs']
        identity = row['fenceId']
        assert identity in created and identity not in seen and row['endMs'] <= created[identity]
        seen.add(identity)
        if row['status'] != 'MEASURED':
            assert 'nanoseconds' not in row
            pending.append(row)
            continue
        assert finite(row['nanoseconds']) and row['nanoseconds'] >= 0
        assert finite(row['resultAtMs']) and row['resultAtMs'] >= row['endMs']
        measured.append(row)
        if identity not in ended:
            unmatched.append(row['ordinal'])
            continue
        assert created[identity] <= starts[identity] <= ended[identity]
        pairs.append(dict(fenceId=identity, gpuMs=row['nanoseconds']/1e6, outputs=row['outputs'], outputBytes=row['outputBytes'],
            firstObservedValidationMs=ended[identity]-created[identity], validationCallbackMs=ended[identity]-starts[identity]))
    assert measured and pairs
    result = dict(animation=dict(queries={k:gpu[k] for k in ['created','deleted','live','availabilityChecks']},
        measured=len(measured), pending=pending, measuredWithoutCompletedFence=unmatched,
        gpuMs=stats([r['nanoseconds']/1e6 for r in measured]),
        pairedFirstObservedValidationMs=stats([r['firstObservedValidationMs'] for r in pairs]),
        pairedValidationCallbackMs=stats([r['validationCallbackMs'] for r in pairs]), pairs=pairs))
    if require_main:
        main, retired = trace['mainGpu'], trace['mainGpuRetirement']
        assert main['scope'] == 'OPT_IN_MAIN3D_GPU_TIME_NOT_TOTAL_FRAME_CPU_OR_SCANOUT'
        assert not main['active'] and main['created'] == main['deleted']+main['pending']
        assert main['deleted'] == len(main['samples']) and main['samples']
        assert retired == dict(created=main['created'], deleted=main['created'], pending=0, active=False, disposed=True)
        previous_frame, previous_tick = 0, -1
        for row in main['samples']:
            assert isinstance(row['frame'], int) and previous_frame < row['frame'] <= main['created']
            assert isinstance(row['tick'], int) and row['tick'] >= previous_tick
            assert isinstance(row['submissions'], int) and row['submissions'] >= 0
            assert finite(row['nanoseconds']) and row['nanoseconds'] >= 0
            assert row['milliseconds'] == row['nanoseconds']/1e6
            previous_frame, previous_tick = row['frame'], row['tick']
        draws = [r for r in main['samples'] if r['submissions'] > 0]
        holds = [r for r in main['samples'] if r['submissions'] == 0]
        assert draws
        result['main'] = dict(measured=len(main['samples']), pendingAtStop=main['pending'], retirement=retired,
            drawingGpuMs=stats([r['milliseconds'] for r in draws]), holdGpuMs=stats([r['milliseconds'] for r in holds]))
    return result


path = pathlib.Path(sys.argv[1]).resolve()
require_main = len(sys.argv) == 2
assert require_main or sys.argv[2:] == ['--animation-only']
raw = json.loads(path.read_text(encoding='utf8'))
stage_path = path.parent / 'input-tail-stage-analysis.json'
stage = json.loads(stage_path.read_text(encoding='utf8'))
assert stage['status'] == 'ALL120_STAGES_VALIDATED' and len(stage['negativeControls']) == 3
for p, expected in stage['hashes'].items():
    assert sha(p) == expected, p
trace = raw['presentationInputTrace']
result = validate(trace, require_main)
controls = [
    ('unavailable', lambda t:t['gpu'].__setitem__('status','UNAVAILABLE')),
    ('live-query', lambda t:t['gpu'].__setitem__('live',1)),
    ('leak', lambda t:t['gpu'].__setitem__('deleted',t['gpu']['deleted']-1)),
    ('foreign-fence', lambda t:t['gpu']['rows'][0].__setitem__('fenceId',t['candidates']+1)),
    ('duplicate-fence', lambda t:t['gpu']['rows'][1].__setitem__('fenceId',t['gpu']['rows'][0]['fenceId'])),
    ('negative-gpu-time', lambda t:next(r for r in t['gpu']['rows'] if r['status']=='MEASURED').__setitem__('nanoseconds',-1)),
    ('disjoint', lambda t:t['gpu']['errors'].append('DISJOINT')),
    ('wrong-chunk-scope', lambda t:t['gpu']['rows'][0].__setitem__('chunks',2)),
    ('reversed-time', lambda t:t['gpu']['rows'][0].__setitem__('endMs',t['gpu']['rows'][0]['beginMs']-1)),
    ('pending-with-result', lambda t:next(r for r in t['gpu']['rows'] if r['status']=='MEASURED').__setitem__('status','PENDING')),
]
if require_main:
    controls += [
        ('main-retirement-leak', lambda t:t['mainGpuRetirement'].__setitem__('deleted',0)),
        ('main-negative-time', lambda t:t['mainGpu']['samples'][0].__setitem__('nanoseconds',-1)),
        ('main-false-milliseconds', lambda t:t['mainGpu']['samples'][0].__setitem__('milliseconds',-1)),
        ('main-foreign-frame', lambda t:t['mainGpu']['samples'][0].__setitem__('frame',t['mainGpu']['created']+1)),
    ]
negative = []
for name, mutate in controls:
    corrupt = copy.deepcopy(trace); mutate(corrupt)
    try:
        validate(corrupt, require_main)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)
record = dict(identity='n08-input-gpu-timing-analysis/1', status='MEASURED_NOT_QUALIFIED', raw=str(path),
    scopes=['animation-deformation-and-first-gather']+(['main3D-drawing-only'] if require_main else []),
    inputBudget=raw['inputSummary']['budget'], inputP95Ms=raw['inputSummary']['p95UpperBoundMs'],
    **result, negativeControls=negative,
    limits=['GPU elapsed includes GPU scheduling inside query brackets. Host fence/validation bounds use a different clock and interval; no subtraction or pure queue duration claim.',
        'Existing ordinary capture already includes animation queries. This added diagnostic includes main query validity/availability overhead; neither it nor zero-submission holds qualify full frame, default-path input or physical scanout.',
        'Pending/unmatched queries remain explicit. Main query excludes shadows, overlay and composite. All original input pixel, ledger and process retirement checks remain.'],
    hashes={str(p):sha(p) for p in [path, stage_path, pathlib.Path(__file__).resolve()]})
out = path.parent/'input-gpu-timing-analysis.json'; assert not out.exists()
out.write_text(json.dumps(record, indent=2)+'\n', encoding='utf8')
print(json.dumps({**{k:v for k,v in record.items() if k not in ('hashes','animation')}, 'animation':{k:v for k,v in record['animation'].items() if k!='pairs'}}))
