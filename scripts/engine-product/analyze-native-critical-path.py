"""Account for deferred callbacks and retain the uninstrumented CPU remainder."""
import collections
import json
import math
from pathlib import Path
import sys

base = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
smoke = read(base / 'window/native-window.json')
history = smoke['nativeCriticalPath']
cpu = smoke['completeFrameTimings']
assert history['version'] == 'native-critical-path-observation/1' and not history['truncated']
assert len(history['callbacks']) == cpu['observedCallbacks']
assert cpu['completedPresentations'] == 4200 and cpu['pendingCallbacks'] == 0
frames, pending, callbacks, deferred, discards = [], collections.defaultdict(float), 0, 0, 0
mesh = collections.defaultdict(float)
for row in history['callbacks']:
    callbacks += 1
    for key,value in row.get('meshParse',{}).items():
        assert math.isfinite(value) and value>=0
        mesh[key]+=value
    for stage in row['stages']:
        value = stage['elapsedMs']
        assert math.isfinite(value) and value >= 0
        pending[stage['stage']] += value
    if row['outcome'] == 'deferred':
        deferred += 1
    elif row['outcome'] == 'discarded':
        discards += 1
        pending, callbacks, deferred = collections.defaultdict(float), 0, 0
        mesh = collections.defaultdict(float)
    else:
        assert row['outcome'] == 'presented'
        original = cpu['rows'][len(frames)]
        assert row['tick'] == original['tick']
        assert callbacks == original['hostCallbacks'] and deferred == original['hostDeferredCallbacks']
        remainder = original['hostCompletePresentationMs'] - sum(pending.values())
        assert remainder >= 0
        pending['uninstrumented_prefix_and_observer_accounting'] = remainder
        frames.append(dict(tick=row['tick'], callbacks=callbacks, deferred=deferred, stages=dict(pending),mesh=dict(mesh)))
        pending, callbacks, deferred = collections.defaultdict(float), 0, 0
        mesh = collections.defaultdict(float)
assert len(frames) == 4200 and callbacks == 0
measured = frames[600:]
def stats(values):
    ordered = sorted(values)
    return dict(count=len(values), meanMs=sum(values)/len(values), p50Ms=ordered[math.ceil(.5*len(values))-1], p95Ms=ordered[math.ceil(.95*len(values))-1], maxMs=max(values), totalMs=sum(values))
names = sorted({name for row in measured for name in row['stages']})
stages = {name: stats([row['stages'].get(name,0) for row in measured]) for name in names}
total = sum(value['totalMs'] for value in stages.values())
for value in stages.values():
    value['cpuSharePercent'] = value['totalMs']/total*100
report = dict(identity='native-critical-path-analysis/1', status='MEASURED_NOT_QUALIFIED', warmupPresentations=600, measuredPresentations=3600,
    observedCallbacks=len(history['callbacks']), measuredCallbacks=sum(r['callbacks'] for r in measured), measuredDeferredCallbacks=sum(r['deferred'] for r in measured),
    completeCpu=stats([r['hostCompletePresentationMs'] for r in cpu['rows'][600:]]), stages=dict(sorted(stages.items(),key=lambda item:-item[1]['totalMs'])),
    scope='Passive observer stage attribution; includes deferred work and CPU remainder. Not ordinary 60Hz or physical input qualification.')
if any(row['mesh'] for row in measured):
    report['meshConversionContainedWithinDrawableConversion']={kind:dict(timing=stats([r['mesh'].get(kind+'Ms',0) for r in measured]),calls=sum(r['mesh'].get(kind+'Calls',0) for r in measured)) for kind in ['static','animated']}
(base/'analysis.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report,indent=2))
