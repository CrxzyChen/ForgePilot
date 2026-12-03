"""Validate all20 callback partitions against enclosing demand wall spans."""
import copy,hashlib,json,sys
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec
spec=spec_from_file_location('demand_parts',Path(__file__).with_name('analyze-controller-demand-parts.py'))
parent=module_from_spec(spec);spec.loader.exec_module(parent)
read=parent.read
names=['resource','main','shadow']
def analyze(raw,costs,instances):
    result=parent.analyze(raw,costs,instances)
    for row in result['rows']:
        sub=row['subcosts'];parts={n:sub['visibility_part_'+n]for n in names}
        assert len([n for n in sub if n.startswith('visibility_part_')])==3
        residual=sub['demand_part_visibility']-sum(parts.values());assert residual>=-.001
        row['visibilityParts']=parts;row['visibilityRemainderMs']=residual
    result['visibilityParts']={n:parent.parent.stats([r['visibilityParts'][n]for r in result['rows']])for n in names}
    result['visibilityRemainder']=parent.parent.stats([r['visibilityRemainderMs']for r in result['rows']])
    return result
if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve();raw=read(folder/'result.json');costpath=Path(raw['targetPreparationCosts']['path']);costs=read(costpath);instances=read(folder/'presentation-instances-analysis.json')
    result=analyze(raw,costs,instances);controls=[]
    for name,change in [
      ('missing-visibility-part',lambda c:[r['subcosts'].pop('visibility_part_main',None)for r in c]),
      ('negative-visibility-part',lambda c:[r['subcosts'].__setitem__('visibility_part_main',-1)for r in c]),
      ('nonfinite-visibility-part',lambda c:[r['subcosts'].__setitem__('visibility_part_main',float('inf'))for r in c]),
      ('false-visibility-conservation',lambda c:[r['subcosts'].__setitem__('visibility_part_main',1000)for r in c]),
      ('unknown-visibility-part',lambda c:[r['subcosts'].__setitem__('visibility_part_unknown',0)for r in c])]:
        changed=copy.deepcopy(costs);change(changed)
        try:analyze(raw,changed,instances)
        except (AssertionError,KeyError):controls.append(dict(name=name,status='REJECTED'))
        else:raise AssertionError(name)
    paths=[folder/'result.json',costpath,folder/'presentation-instances-analysis.json',Path(__file__).resolve(),Path(parent.__file__).resolve(),Path(parent.parent.__file__).resolve(),Path('docs/development/contracts/N08-CONTROLLER-VISIBILITY-PARTS.json').resolve()]
    record=dict(identity='n08-controller-visibility-parts-analysis/1',status='ALL20_EXACT_INSTANCE_VISIBILITY_PARTITION',productionChanged=False,qualification='NOT_RUN',**result,negativeControls=controls,limitations=['Wall-time includes observer/native/GC/preemption; no CPU occupancy claim.','Nested subparts must not be added to frame total; original work/calls preserved.'],hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in paths})
    out=folder/'controller-visibility-analysis.json'
    with out.open('x',encoding='utf-8')as f:json.dump(record,f,indent=2)
    print(json.dumps(dict(path=str(out),visibilityParts=record['visibilityParts'],remainder=record['visibilityRemainder'],negativeControls=controls)))
