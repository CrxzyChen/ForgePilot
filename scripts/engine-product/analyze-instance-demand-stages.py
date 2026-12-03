"""Validate demand sub-stages within the same matched preparation instances."""
import copy
import hashlib
import json
import pathlib
import sys

folder = pathlib.Path(sys.argv[1]).resolve()
source = folder/'instance-resource-phases-analysis.json'
report = json.loads(source.read_text(encoding='utf-8'))
contract = pathlib.Path('docs/development/contracts/N08-INSTANCE-DEMAND-STAGES.json').resolve()
spec = json.loads(contract.read_text(encoding='utf-8'))
names = ['demand_stage_'+name for name in spec['demandStages']]


def check(rows):
    residuals = []
    for row in rows:
        costs = row['sample']['subcosts']
        assert all(name in costs and costs[name] >= 0 for name in names)
        residual = costs['resource_stage_demand_and_cadence']-sum(costs[name] for name in names)
        assert residual >= -1e-6
        residuals.append(residual)
    assert len(rows) >= 100
    return residuals


residuals = check(report['rows'])
negative = []
for name, mutate in [
    ('missing-demand-stage', lambda rows: rows[0]['sample']['subcosts'].pop(names[0])),
    ('excess-demand-time', lambda rows: rows[0]['sample']['subcosts'].__setitem__(names[1], 1000000)),
    ('negative-demand-time', lambda rows: rows[0]['sample']['subcosts'].__setitem__(names[2], -1)),
]:
    rows = copy.deepcopy(report['rows'])
    mutate(rows)
    try:
        check(rows)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)
hashes = dict(report['hashes'])
for path, digest in hashes.items():
    assert hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest() == digest
for path in [source, contract, pathlib.Path(__file__).resolve()]:
    hashes[str(path)] = hashlib.sha256(path.read_bytes()).hexdigest()
out = folder/'instance-demand-stages-analysis.json'
result = dict(identity='n08-instance-demand-stages-analysis/1', status='DEMAND_STAGES_CONSERVE_MATCHED_INSTANCE_TIME',
              qualification='NOT_RUN', raw=report['raw'], matched=report['matched'],
              stages={name: report['subcosts'][name] for name in names},
              remainingCadenceAndBoundaryMs=dict(totalMs=sum(residuals), meanMs=sum(residuals)/len(residuals)),
              negativeControls=negative, hashes=hashes)
with out.open('x', encoding='utf-8') as stream:
    json.dump(result, stream, indent=2)
print(json.dumps(dict(path=str(out), stages=result['stages'], remaining=result['remainingCadenceAndBoundaryMs'], negativeControls=negative)))
