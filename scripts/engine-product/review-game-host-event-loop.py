"""Review source-bound callback diagnosis and ordinary async-startup behavior.

Arguments: candidate base, before mixed/UI reports, after mixed/UI reports,
actual startup-close report, archived original diagnostic method.
"""
import copy
import hashlib
import json
import math
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[2]
base, before_mixed, before_ui, after_mixed, after_ui, startup_path, old_method = map(Path, sys.argv[1:])
base = base.resolve()
assert base.is_relative_to(root/'artifacts/engine-product/N08')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
evidence = []
def bind(path):
    path = Path(path).resolve()
    evidence.append(dict(path=str(path), sha256=sha(path)))
    return read(path)

def validate(trace):
    assert trace['status'] == 'MEASURED' and trace['omitted'] == 0
    assert not trace['stackImbalance'] and trace['activeSpans'] == 0 and trace['probeJoined']
    rows = trace['rows']; ids = {r['id']: r for r in rows}
    assert len(ids) == len(rows)
    for row in rows:
        assert all(isinstance(row[k], (int, float)) and math.isfinite(row[k]) and row[k] >= 0
                   for k in ['startUs', 'wallUs', 'exclusiveUs'])
        assert row['exclusiveUs'] <= row['wallUs']
        if row['parent'] is not None:
            parent = ids[row['parent']]
            assert parent['startUs'] <= row['startUs']
            assert row['startUs']+row['wallUs'] <= parent['startUs']+parent['wallUs']+2
    warm = [r for r in rows if r['tick'] >= 120]
    assert sum(r['stage'].startswith('callback.') for r in warm) > 100
    for stage in ['commit.state-install', 'commit.validation', 'ui.layout-install', 'ui.validation-and-patches']:
        assert any(r['stage'] == stage for r in warm), stage
    assert len(trace['dispatch']) > 100
    assert all(r['receivedUs'] >= r['sentUs'] and r['timerLateUs'] >= 0 for r in trace['dispatch'])

negative = []
diagnosis = {}
for label, path in [('beforeMixed', before_mixed), ('beforeUi', before_ui),
                    ('afterMixed', after_mixed), ('afterUi', after_ui)]:
    data = bind(path)
    assert data['status'] == 'MEASURED_NOT_QUALIFIED' and data['exit'] == 0
    binding = bind(data['build']); archive = Path(data['build']).parent/'sources'
    assert sha(binding['executable']) == binding['executableSha256']
    for source, expected in binding['sourceHashes'].items():
        # Baseline sources are intentionally different: verify their exact archive.
        assert sha(archive/Path(source).relative_to(root)) == expected, source
    for source, expected in data['hashes'].items():
        if source in binding['sourceHashes']:
            assert expected == binding['sourceHashes'][source]
        elif source.endswith('measure-game-host-event-loop.py') and label.startswith('before'):
            assert sha(old_method) == expected
        else:
            assert sha(source) == expected, source
    if label.startswith('after'):
        assert Path(data['build']).resolve() == base/'after/build-binding.json'
    assert sha(data['trace']['path']) == data['trace']['sha256']
    raw = [json.loads(line) for line in Path(data['trace']['path']).read_text(encoding='utf8').splitlines() if line.startswith('{')]
    traces = [r for r in raw if r.get('kind') == 'game-host-event-loop/1']; assert len(traces) == 1
    trace = traces[0]; validate(trace)
    for mutation in ['truncated', 'unjoined', 'missing-layout', 'invalid-duration', 'invalid-dispatch']:
        bad = copy.deepcopy(trace)
        if mutation == 'truncated': bad['omitted'] = 1
        if mutation == 'unjoined': bad['probeJoined'] = False
        if mutation == 'missing-layout': bad['rows'] = [r for r in bad['rows'] if r['stage'] != 'ui.layout-install']
        if mutation == 'invalid-duration': bad['rows'][0]['exclusiveUs'] = bad['rows'][0]['wallUs']+1
        if mutation == 'invalid-dispatch': bad['dispatch'][0]['receivedUs'] = bad['dispatch'][0]['sentUs']-1
        try: validate(bad)
        except (AssertionError, KeyError): negative.append(label+':'+mutation)
        else: raise AssertionError('ACCEPTED_INVALID_TRACE:'+mutation)
    stages = {k: v['wall'] for k, v in data['stages'].items()
              if k.startswith(('ui.', 'commit.', 'lifecycle.'))}
    item = dict(callbacks=data['callbacks'], dispatch=data['dispatchLatency'], stages=stages,
                startupCallbackMs=[r['wallUs']/1000 for r in data['startup']],
                longCallbacks=data['longCallbacks'])
    if data['mode'] == 'ui':
        ui = data['uiJourney']
        assert ui['status'] == 'PASS' and not ui['failures'] and len(ui['actions']) == 20
        assert {a['kind'] for a in ui['actions']} == {'pointer', 'enter', 'space'}
        end = next(r for r in raw if r.get('stage') == 'window-loop-ended')['details']
        work = end['nativeUiRetirement']['before']['work']
        assert work['layoutNodes'] > 0 and work['stateNodes'] > 0 and work['maxVisibleNodes'] > 0
        assert end['nativeUiRetirement']['after']['closed'] and end['failure'] is None
        item.update(uiWork=work, uiPixelP95UpperBoundMs=ui['p95UpperBoundMs'])
    if label.startswith('after'):
        item.update(renderStartup=data['renderStartup'], initializationCallbacks=data['initializationCallbacks'],
                    initializationDispatch=data['initializationDispatch'])
        assert item['renderStartup']['status'] == 'ready'
        assert item['renderStartup']['instanceMs'] > 0 and item['renderStartup']['deviceAndPipelinesMs'] > 0
    diagnosis[label] = item

startup = bind(startup_path)
assert startup['status'] == 'PASS_ACTUAL_STARTUP_CANCELLATION' and len(startup['cases']) == 2
assert {c['phase'] for c in startup['cases']} == {'instance', 'device-and-pipelines'}
for source, expected in startup['hashes'].items(): assert sha(source) == expected, source
for case in startup['cases']:
    assert case['status'] == 'PASS' and case['exit'] == 0 and not case.get('forcedCleanup')
    assert case['terminal']['failure'] is None and case['terminal']['renderService']['retired']
    assert case['terminal']['renderService']['frames'] == 0
    assert case['terminal']['renderService']['startup']['status'].startswith('cancelled')
    assert sha(case['stderr']['path']) == case['stderr']['sha256']

ordinary = bind(base/'render-owner-acceptance.json')
assert ordinary['status'] == 'PASS_ORDINARY_RENDER_OWNER_NOT_FULL_QUALIFICATION'
rust = bind(ordinary['rust']['path']); names = set()
for case in rust['cases']:
    log = (Path(ordinary['rust']['path']).parent/(case['filter'].replace('::', '-')+'.log')).read_text(encoding='utf8')
    outcomes = re.findall(r'^test (\S+) \.\.\. (.*?)(?=^test |^test result:|\Z)', log, re.M|re.S)
    names.update(name for name, body in outcomes if body.strip().splitlines()[-1] == 'ok')
for suffix in ['nested_early_return_spans_account_parent_and_exclusive_time',
               'blocked_initialization_keeps_input_and_cancel_nonblocking_and_cannot_revive',
               'initialization_failure_and_panic_never_publish_ready',
               'startup_inputs_keep_sequence_order_and_apply_once_after_ready',
               'player_delivery_initial_handoff_rejects_invalid_before_move']:
    assert any(name.endswith('::'+suffix) for name in names), suffix

report = dict(identity='game-host-event-loop-acceptance/1',
    status='PASS_MEASURED_ASYNC_STARTUP_ORDINARY_NOT_FULL_QUALIFICATION', diagnosis=diagnosis,
    startupCases=[{k: v for k, v in c.items() if k != 'terminal'} for c in startup['cases']],
    ordinary=str(base/'render-owner-acceptance.json'), frames=ordinary['frames'], inputs=ordinary['inputs'],
    rust=ordinary['rust'], qualification=ordinary['qualification'], evidence=evidence,
    method=dict(path=str(Path(__file__).resolve()), sha256=sha(__file__)), negativeControls=negative,
    limitations=['Diagnostic probes add observation load; ordinary gates run with probes disabled.',
        'Synthetic dispatch includes native pump/OS scheduling outside measured application callbacks; it is not OS keyboard or photon latency.',
        'Cold window/surface acquisition stays on the interaction thread; real resource retirement is still required.',
        'Retirement callback costs remain in the diagnosis, including final resource destruction; no bounded-latency guarantee for arbitrary workloads or drivers.',
        'Single before/after windows do not establish causal improvement of warm input latency.',
        'Repeated-state submissions and cadence tails are retained in frames; a zero-repeat window does not prove stable 60Hz.'])
destination = base/'game-host-event-loop-acceptance.json'; assert not destination.exists()
destination.write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(path=str(destination), status=report['status'], negativeControls=len(negative))))
