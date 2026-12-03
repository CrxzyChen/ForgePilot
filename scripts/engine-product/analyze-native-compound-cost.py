"""Join bounded native wall durations to observed Worker requests, without clock inference."""
import hashlib
import json
import math
import pathlib
import sys

folder = pathlib.Path(sys.argv[1]).resolve()
load = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
timeline = load(folder / 'compound-timeline-analysis.json')
trace = load(folder / 'schedule-timeline.json')
receipt = load(folder / 'native-compound-cost-receipt.json')
raw = (folder / 'native-compound-cost.jsonl').read_bytes()
assert receipt == dict(version='native-compound-cost-collection/1', bytes=len(raw), maxBytes=65536, maxRecords=128)
assert len(raw) <= 65536
records = [json.loads(line) for line in raw.splitlines()]
assert len(records) == 128
groups = {phase: [r for r in records if r['phase'] == phase] for phase in ['compound', 'frame']}
assert all(len(group) == 64 for group in groups.values())
for group in groups.values():
    assert [r['sequence'] for r in group] == list(range(64))
    assert [r['tick'] for r in group] == list(range(1, 65))
    assert all(r['version'] == 'native-compound-cost-trace/1' for r in group)
pairs = {p['tick']: p for p in timeline['pairs']}
joined = []
for handler, frame in zip(groups['compound'], groups['frame']):
    assert handler['sequence'] == frame['sequence'] and handler['tick'] == frame['tick']
    assert handler['committed_ticks'] == 1 and not handler['gameplay_failed'] and not handler['presentation_failed']
    cost = frame['cost']
    assert cost['response_ok']
    values = {k: v for k, v in handler.items() if k.endswith('_ms')}
    values.update({k: v for k, v in cost.items() if k.endswith('_ms')})
    assert all(isinstance(v, (float, int)) and math.isfinite(v) and v >= 0 for v in values.values())
    assert values['step_wall_ms'] <= values['advance_pose_wall_ms']
    assert values['advance_pose_wall_ms'] + values['encode_wall_ms'] <= values['handler_wall_ms'] + 1e-6
    pair = pairs[handler['tick']]
    assert pair['stdoutBytes'] == cost['stdout_bytes']
    assert abs(pair['simulationMs'] - values['step_wall_ms']) < 1e-9
    values['advance_pose_outside_step_wall_ms'] = values['advance_pose_wall_ms'] - values['step_wall_ms']
    values['handler_outside_advance_encode_wall_ms'] = values['handler_wall_ms'] - values['advance_pose_wall_ms'] - values['encode_wall_ms']
    request = next(r for r in trace['rows'] if r[1] == 13 and r[4] == handler['tick'])
    pulse_gaps = [r for r in timeline['pulseGaps'] if r[2] < request[3] and r[3] > request[2]]
    joined.append(dict(tick=handler['tick'], sequence=handler['sequence'], native=values,
                       stdoutBytes=cost['stdout_bytes'], timeline=pair, overlappingMainPulseGaps=pulse_gaps))

def stats(values):
    values = sorted(values)
    return dict(count=len(values), minimum=values[0], p50=values[math.ceil(len(values)*.5)-1],
                p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1], mean=sum(values)/len(values))

# Tick 1 is a paused bootstrap followed by a readiness/screenshot wait, not continuous playback.
playback = joined[1:]
native_stats = {k: stats(p['native'][k] for p in playback) for k in playback[0]['native']}
clock = {r['tick']: int(r['completedAtNs']) for r in load(folder / 'ledger.json')['report']['completionClock']['commits']}
last = timeline['overload']['tick']
elapsed = (clock[last] - clock[2]) / 1e6
hashes = dict(timeline['hashes'])
for p, h in hashes.items():
    assert sha(p) == h, p
for p in [__file__, folder / 'compound-timeline-analysis.json', folder / 'native-compound-cost.jsonl',
          folder / 'native-compound-cost-receipt.json', 'docs/development/contracts/N08-NATIVE-COMPOUND-COST.json']:
    hashes[str(p)] = sha(p)
result = dict(identity='n08-native-compound-cost-analysis/1', status='PAIRED_NATIVE_DIAGNOSTIC', qualification='NOT_RUN',
              coverage=dict(records=len(records), bytes=len(raw), pairedTicks=[1,64], playbackStatisticsTicks=[2,64],
                            completeWindowTicks=last, timeline=timeline['coverage']),
              windowStatus=timeline['windowStatus'], progress=timeline['progress'], overload=timeline['overload'],
              normalExit=timeline['normalExit'], nativeStats=native_stats, joined=joined,
              longestPipeFlush=max(playback, key=lambda p: p['native']['pipe_flush_wall_ms']),
              playbackCommitRate=dict(firstTick=2,lastTick=last,intervals=last-2,elapsedMs=elapsed,hertz=(last-2)*1000/elapsed),
              hashes=hashes, limitations=[
                  'Every native duration is elapsed wall time including descheduling, not CPU. No native timestamp is converted to the JS clock.',
                  'Advance-plus-pose minus step includes preflight, advance receipt construction and presentation; it is not isolated pose CPU.',
                  'Frame preparation includes serialization/fallback and result destruction. Pipe flush includes output backpressure and OS wait.',
                  'An overlapping main pulse gap and long native flush establish correlation, not a unique cause of the main-thread stall.',
                  'Bounded stderr diagnostics can perturb scheduling. Diagnostic failure is not comparative performance qualification.',
                  'Tick 1 bootstrap and its subsequent paused readiness wait are excluded from playback statistics and commit rate; the generic timeline rate includes them and must not be used for cadence.',
                  f'Native records cover only ticks 1 through 64, not the subsequent failure at tick{last}. Final PID-birth negatives were not reached.'
              ])
out = folder / 'native-compound-cost-analysis.json'
out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(path=str(out), coverage=result['coverage'], nativeStats=native_stats,
                     longestPipeFlush=result['longestPipeFlush'], playbackCommitRate=result['playbackCommitRate']), ensure_ascii=True))
