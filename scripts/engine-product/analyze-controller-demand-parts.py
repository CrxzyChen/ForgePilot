"""Conserve demand subspans inside the original exact-instance resource cohort."""
import copy,hashlib,json,math,statistics,sys
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec
spec=spec_from_file_location('resource_parts',Path(__file__).with_name('analyze-target-resource-parts.py'))
parent=module_from_spec(spec);spec.loader.exec_module(parent)
read=parent.read
names=['packet_ownership','request_validation','palette','bounds','visibility','finalize']
def analyze(raw,costs,instances):
    result=parent.analyze(raw,costs,instances)
    for row in result['rows']:
        sub=row['subcosts'];parts={n:sub['demand_part_'+n] for n in names}
        assert len([n for n in sub if n.startswith('demand_part_')])==6
        assert all(math.isfinite(v) and v>=0 for v in parts.values())
        residual=sub['resource_part_demand_and_cadence']-sum(parts.values())
        assert residual>=-.001
        row['demandParts']=parts;row['demandCadenceRemainderMs']=residual
    result['demandParts']={n:parent.stats([r['demandParts'][n] for r in result['rows']])for n in names}
    result['demandCadenceRemainder']=parent.stats([r['demandCadenceRemainderMs']for r in result['rows']])
    return result
if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve();raw=read(folder/'result.json');costpath=Path(raw['targetPreparationCosts']['path']);costs=read(costpath);instances=read(folder/'presentation-instances-analysis.json')
    result=analyze(raw,costs,instances);controls=[]
    for name,change in [
      ('missing-demand-part',lambda c:[r['subcosts'].pop('demand_part_bounds',None)for r in c]),
      ('negative-demand-part',lambda c:[r['subcosts'].__setitem__('demand_part_bounds',-1)for r in c]),
      ('nonfinite-demand-part',lambda c:[r['subcosts'].__setitem__('demand_part_bounds',float('inf'))for r in c]),
      ('false-demand-conservation',lambda c:[r['subcosts'].__setitem__('demand_part_bounds',1000)for r in c]),
      ('unknown-demand-part',lambda c:[r['subcosts'].__setitem__('demand_part_unknown',0)for r in c])]:
        changed=copy.deepcopy(costs);change(changed)
        try:analyze(raw,changed,instances)
        except (AssertionError,KeyError):controls.append(dict(name=name,status='REJECTED'))
        else:raise AssertionError(name)
    paths=[folder/'result.json',costpath,folder/'presentation-instances-analysis.json',Path(__file__).resolve(),Path(parent.__file__).resolve(),Path('docs/development/contracts/N08-CONTROLLER-DEMAND-PARTS.json').resolve()]
    record=dict(identity='n08-controller-demand-parts-analysis/1',status='ALL20_EXACT_INSTANCE_DEMAND_PARTITION',productionChanged=False,qualification='NOT_RUN',**result,negativeControls=controls,
      limitations=['Wall time includes native, GC and preemption; not a CPU sampler. No cross-window subtraction.','Six synchronous subspans are inside demand_and_cadence; remainder includes cadence, filtering, and instrumentation.','Original resources and subcosts overlap; do not add nested durations to frame total.'],hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in paths})
    out=folder/'controller-demand-analysis.json'
    with out.open('x',encoding='utf-8')as f:json.dump(record,f,indent=2)
    print(json.dumps(dict(path=str(out),demandParts=record['demandParts'],remainder=record['demandCadenceRemainder'],negativeControls=controls)))
