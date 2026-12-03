"""Join CPU resource phases by actual preparation instance, never tick alone."""
import copy
import hashlib
import importlib.util
import json
import math
import pathlib
import sys

module_path = pathlib.Path('scripts/engine-product/analyze-presentation-instances.py').resolve()
spec = importlib.util.spec_from_file_location('instance_analysis', module_path)
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
read, stats = base.read, base.stats
contract_path = pathlib.Path('docs/development/contracts/N08-INSTANCE-RESOURCE-PHASES-ANCHORS.json').resolve()
contract = read(contract_path)
stages = ['resource_stage_'+name for name in contract['resourceStages']]


def analyze(raw, cpu, instances):
    assert raw['status'] == 'PASS' and len(cpu) == 128
    frames = {frame['id']: frame for frame in instances['frames']}
    trailing = {frame['id'] for frame in instances['trailing']}
    matched, excluded, seen = [], [], set()
    for index, row in enumerate(cpu):
        ident = row['instanceId']
        assert isinstance(ident, int) and 0 <= ident <= instances['created']
        assert all(math.isfinite(value) and value >= 0 for group in ('phases', 'subcosts', 'work') for value in row[group].values())
        assert math.isfinite(row['elapsedMs']) and row['elapsedMs'] >= 0
        assert abs(sum(row['phases'].values())-row['elapsedMs']) < .001
        if ident == 0:
            excluded.append(dict(index=index, tick=row['tick'], reason='RETAINED_PICTURE' if row['work'].get('retained_picture') else 'OUTSIDE_INSTANCE_TRACE', sample=row))
            continue
        assert ident not in seen
        seen.add(ident)
        if ident in trailing:
            excluded.append(dict(index=index, instance=ident, reason='INSTANCE_NOT_PUBLISHED_WITHIN_TRACE', sample=row))
            continue
        assert ident in frames
        frame = frames[ident]
        assert row['tick'] == frame['tick'] and not row['work'].get('retained_picture')
        assert all(name in row['subcosts'] for name in stages)
        resource_total = sum(row['subcosts'][name] for name in stages)
        resource_residual = row['phases']['resources_camera']-resource_total
        active_residual = frame['phaseMs']['activeStep']-row['elapsedMs']
        assert resource_residual >= -1e-6 and active_residual >= -1e-6
        matched.append(dict(instance=ident, tick=row['tick'], sample=row,
                            activeStepMs=frame['phaseMs']['activeStep'],
                            outsideCpuObserverMs=active_residual,
                            resourceBoundaryResidualMs=resource_residual))
    assert len(matched) >= 100 and len(matched)+len(excluded) == 128
    return dict(matched=len(matched), excluded=excluded,
                resourceStages={name: stats([r['sample']['subcosts'][name] for r in matched]) for name in stages},
                phases={name: stats([r['sample']['phases'].get(name, 0) for r in matched]) for name in sorted({k for r in matched for k in r['sample']['phases']})},
                subcosts={name: stats([r['sample']['subcosts'].get(name, 0) for r in matched]) for name in sorted({k for r in matched for k in r['sample']['subcosts']}) if name not in stages},
                work={name: stats([r['sample']['work'].get(name, 0) for r in matched]) for name in sorted({k for r in matched for k in r['sample']['work']})},
                observerElapsedMs=stats([r['sample']['elapsedMs'] for r in matched]),
                outsideCpuObserverMs=stats([r['outsideCpuObserverMs'] for r in matched]),
                resourceBoundaryResidualMs=stats([r['resourceBoundaryResidualMs'] for r in matched]), rows=matched)


path = pathlib.Path(sys.argv[1]).resolve()
raw = read(path)
cpu_path = pathlib.Path(raw['cpuPhases']['path'])
assert hashlib.sha256(cpu_path.read_bytes()).hexdigest() == raw['cpuPhases']['sha256']
cpu = read(cpu_path)
instance_path = path.parent/'presentation-instances-analysis.json'
instances = read(instance_path)
assert len(instances['negativeControls']) == 10
result = analyze(raw, cpu, instances)
first_index = next(i for i, r in enumerate(cpu) if r['instanceId'] in {f['id'] for f in instances['frames']})
negative = []
for name, mutate in [
    ('missing-cpu-sample', lambda rows: rows.pop()),
    ('foreign-instance', lambda rows: rows[first_index].__setitem__('instanceId', instances['created']+1)),
    ('duplicate-instance', lambda rows: rows.__setitem__(first_index+1, copy.deepcopy(rows[first_index]))),
    ('wrong-tick', lambda rows: rows[first_index].__setitem__('tick', 999999)),
    ('missing-resource-stage', lambda rows: rows[first_index]['subcosts'].pop(stages[0])),
    ('inflated-resource-stage', lambda rows: rows[first_index]['subcosts'].__setitem__(stages[0], 1000000)),
    ('negative-work', lambda rows: rows[first_index]['work'].__setitem__('invalid', -1)),
]:
    broken = copy.deepcopy(cpu)
    mutate(broken)
    try:
        analyze(raw, broken, instances)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)
files = [path, cpu_path, instance_path, contract_path, module_path, pathlib.Path(__file__).resolve()]
record = dict(identity='n08-instance-resource-phases-analysis/1', status='CPU_PHASES_JOINED_TO_EXACT_INSTANCES',
              qualification='NOT_RUN', raw=str(path), negativeControls=negative, **result,
              limitations=['Terminal128 CPU samples, explicitly excluding retained pictures and unrecorded boundary instances. No tick-only matching.',
                           'Resource stages partition resources_camera. Other subcosts overlap phases and are not additive.',
                           'Active wall time includes native/driver/GC work; the observer adds cost. Not ordinary frame or GPU qualification.'],
              hashes={str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in files})
out = path.parent/'instance-resource-phases-analysis.json'
with out.open('x', encoding='utf-8') as stream:
    json.dump(record, stream, indent=2)
print(json.dumps(dict(path=str(out), matched=result['matched'], excluded=len(result['excluded']),
                      phases=result['phases'], resourceStages=result['resourceStages'],
                      outsideCpuObserverMs=result['outsideCpuObserverMs'], negativeControls=negative)))
