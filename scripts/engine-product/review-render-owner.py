"""Require actual ordinary render-owner records in addition to the original gates."""
import hashlib
import json
import math
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[2]
base = Path(sys.argv[1]).resolve()
rust_path = Path(sys.argv[2]).resolve()
assert base.is_relative_to(root/'artifacts/engine-product/N08')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding = read(base/'after/build-binding.json')
for path, expected in binding['sourceHashes'].items():
    assert sha(path) == expected, path
ordinary = read(base/'tick-preparation-review.json')
assert ordinary['status'] == 'PASS_ORDINARY_CANDIDATE_VALIDATION_NOT_FULL_QUALIFICATION'
audio = read(base/'independent-audio/result.json')
assert audio['status'] == 'PASS_ORDINARY_AUDIO_LIFECYCLE_NOT_LISTENING'
assert len(audio['cases']) == 2 and not audio['failures'] and not audio['skips']
rust = read(rust_path)
assert rust['status'] == 'PASS_TARGETED_NOT_PERFORMANCE'
for path, expected in rust['sourceHashes'].items():
    assert sha(path) == expected, path
names, ignored = set(), set()
for case in rust['cases']:
    assert case['status'] == 'ok' and case['passed'] > 0 and case['failed'] == case['exitCode'] == 0
    log = (rust_path.parent/(case['filter'].replace('::','-')+'.log')).read_text(encoding='utf8')
    outcomes = re.findall(r'^test (\S+) \.\.\. (.*?)(?=^test |^test result:|\Z)', log, re.M|re.S)
    passed = {name for name, body in outcomes if body.strip().splitlines()[-1] == 'ok'}
    skipped = {name for name, body in outcomes if body.startswith('ignored')}
    assert len(passed)==case['passed'] and len(skipped)==case['ignored']
    names.update(passed)
    ignored.update(skipped)
required = ['blocked_render_does_not_block_authoritative_input_or_audio_admission',
            'replacement_waits_for_render_barrier_without_blocking_the_interaction_owner',
            'single_frame_credit_rejects_a_second_frame_without_waiting',
            'panic_is_reported_and_owner_retires_without_successful_frame',
            'busy_window_admission_cost_is_retained_at_retirement',
            'admitted_local_refresh_cancelled_before_execution_keeps_cancellation_identity',
            'render_failure_cannot_skip_simulation_and_ui_retirement',
            'detached_painter_reuses_versioned_inputs_and_keeps_interaction_independent',
            'detached_legacy_painter_preserves_cached_focus_and_new_text']
assert all(any(n.endswith('::'+suffix) for n in names) for suffix in required)

def validate(work):
    assert work['interactionThread'] and work['renderThread'] != work['interactionThread']
    assert work['retired'] and not work['samplesTruncated'] and work['frames'] >= 4200
    rows = [r for r in work['samples'] if r['presentation'] is not None]
    assert [r['presentation'] for r in rows] == list(range(1,4201))
    for row in work['samples']:
        for field in ['hostAdmissionMs','queueMs','executionMs']:
            assert isinstance(row[field],(int,float)) and math.isfinite(row[field]) and row[field] >= 0
    return rows[600:]

def distribution(values):
    values = sorted(values)
    return dict(samples=len(values),p50Ms=values[math.ceil(len(values)*.5)-1],
                p95Ms=values[math.ceil(len(values)*.95)-1],p99Ms=values[math.ceil(len(values)*.99)-1],maxMs=values[-1])

trace_path = base/'after/window/stderr.txt'
trace = [json.loads(line) for line in trace_path.read_text(encoding='utf8').splitlines() if line.startswith('{')]
ends = [r for r in trace if r.get('stage') == 'window-loop-ended']
assert len(ends) == 1 and ends[0]['details']['failure'] is None
collection=ordinary.get('collection',dict(path=str(base/'service-ordinary-results.json')))
state = read(collection['path'])
if 'sha256' in collection:assert sha(collection['path'])==collection['sha256']
studio_join_path = next(s['stdout'] for s in state['steps'] if s['name']=='studio-frame-join')
studio_path = read(studio_join_path)['path']
studio = read(studio_path)
works = dict(player=ends[0]['details']['renderService'],studio=studio['renderService'])
observed = {}
negative = []
for host, work in works.items():
    rows = validate(work)
    observed[host] = dict(interactionThread=work['interactionThread'],renderThread=work['renderThread'],
        retired=work['retired'],attempts=work['frames'],controls=work['controls'],
        admission=distribution([r['hostAdmissionMs'] for r in rows]),
        queue=distribution([r['queueMs'] for r in rows]),
        execution=distribution([r['executionMs'] for r in rows]))
    for mutation in ['same-thread','not-retired','truncated','missing-frame','invalid-queue']:
        bad = json.loads(json.dumps(work))
        if mutation=='same-thread':bad['renderThread']=bad['interactionThread']
        if mutation=='not-retired':bad['retired']=False
        if mutation=='truncated':bad['samplesTruncated']=True
        if mutation=='missing-frame':bad['samples'].pop()
        if mutation=='invalid-queue':bad['samples'][0]['queueMs']=-1
        try:validate(bad)
        except AssertionError:negative.append(host+':'+mutation)
        else:raise AssertionError('NEGATIVE_CONTROL_ACCEPTED:'+mutation)
report = dict(identity='render-owner-stage-acceptance/1',status='PASS_ORDINARY_RENDER_OWNER_NOT_FULL_QUALIFICATION',
    build=str(base/'after/build-binding.json'),ordinary=str(base/'tick-preparation-review.json'),
    audio=str(base/'independent-audio/result.json'),rust=dict(path=str(rust_path),distinctPassed=len(names),
        executions=sum(c['passed'] for c in rust['cases']),ignored=sorted(ignored)),
    frames=ordinary['frames'],inputs=ordinary['inputs'],render=observed,negativeControls=negative,
    evidence=[dict(path=str(p),sha256=sha(p)) for p in [Path(__file__).resolve(),trace_path,Path(studio_path),rust_path,
        base/'tick-preparation-review.json',base/'independent-audio/result.json']],
    originalFailure=ordinary.get('originalFailure'),qualification=ordinary['qualification'],listening='OWNER_DEFERRED',
    limitations=['Window admission includes deferred callback costs; execution includes driver waits within render calls.',
                'Queue time is reported separately, not relabelled as CPU work.',
                'Initial window/surface/device creation remains a cold startup boundary.',
                'New-state submission rate is not physical scanout or photon latency.'])
path=base/'render-owner-acceptance.json'
assert not path.exists()
path.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(path),status=report['status'],rust=report['rust'],render=observed,
    qualification=report['qualification'])))
