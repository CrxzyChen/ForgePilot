"""Exact target output subcosts plus separate observed fence-readiness latency."""
import copy,hashlib,json,sys
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec
spec=spec_from_file_location('resource_parts',Path(__file__).with_name('analyze-target-resource-parts.py'))
parent=module_from_spec(spec);spec.loader.exec_module(parent)
read=parent.read
names=['admission','submission','fence_callback','certificate_read','readback','gl_error','numeric','readback_cleanup','commit']
def analyze(raw,costs,instances):
    result=parent.analyze(raw,costs,instances)
    for row in result['rows']:
        sub=row['subcosts'];work=row['work'];assert work['output_probe']==1
        assert all(isinstance(work[n],int)and work[n]>=0 for n in ['output_requests','output_new','output_bytes','output_certified'])
        assert work['output_new']<=work['output_requests']<=4096 and work['output_certified']in(0,1)
        assert set(n[12:]for n in sub if n.startswith('output_part_'))<=set(names)
        required=['admission','commit']+(['submission','fence_callback','certificate_read','readback_cleanup']if work['output_new']else[])
        if work['output_new']and not work['output_certified']:required+=['readback','gl_error','numeric']
        assert all('output_part_'+n in sub for n in required)
        parts={n:sub.get('output_part_'+n,0)for n in names}
        residual=sub['selected_output_acquire']-sum(parts.values());assert residual>=-.001
        frame=next(f for f in instances['frames']if f['id']==row['instance'])
        fences=[f for f in frame['fences']if f['role']==0]
        assert all(f['instance']==row['instance']and f['observedReadyAfterMs']>=0 for f in fences)
        row.update(outputParts=parts,acquireRemainderMs=residual,animationFences=fences)
    result['outputParts']={n:parent.stats([r['outputParts'][n]for r in result['rows']])for n in names}
    result['acquireRemainder']=parent.stats([r['acquireRemainderMs']for r in result['rows']])
    result['animationFenceReadiness']=parent.stats([f['observedReadyAfterMs']for r in result['rows']for f in r['animationFences']])
    result['newOutputTargets']=sum(r['work']['output_new']>0 for r in result['rows'])
    return result
if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve();raw=read(folder/'result.json');costpath=Path(raw['targetPreparationCosts']['path']);costs=read(costpath);instances=read(folder/'presentation-instances-analysis.json')
    result=analyze(raw,costs,instances);controls=[]
    for name,change in [
      ('missing-output-part',lambda c:[r['subcosts'].pop('output_part_admission',None)for r in c]),
      ('negative-output-part',lambda c:[r['subcosts'].__setitem__('output_part_admission',-1)for r in c]),
      ('nonfinite-output-part',lambda c:[r['subcosts'].__setitem__('output_part_admission',float('inf'))for r in c]),
      ('false-output-conservation',lambda c:[r['subcosts'].__setitem__('output_part_admission',1000)for r in c]),
      ('unknown-output-part',lambda c:[r['subcosts'].__setitem__('output_part_unknown',0)for r in c]),
      ('impossible-output-count',lambda c:[r['work'].__setitem__('output_new',5000)for r in c]),
      ('missing-output-probe',lambda c:[r['work'].pop('output_probe',None)for r in c])]:
        changed=copy.deepcopy(costs);change(changed)
        try:analyze(raw,changed,instances)
        except (AssertionError,KeyError):controls.append(dict(name=name,status='REJECTED'))
        else:raise AssertionError(name)
    paths=[folder/'result.json',costpath,folder/'presentation-instances-analysis.json',Path(__file__).resolve(),Path(parent.__file__).resolve(),Path('docs/development/contracts/N08-TARGET-OUTPUT-PARTS.json').resolve()]
    record=dict(identity='n08-target-output-parts-analysis/1',status='ALL20_EXACT_INSTANCE_OUTPUT_PARTITION',productionChanged=False,qualification='NOT_RUN',**result,negativeControls=controls,limitations=['ActiveNow excludes suspended generator time; includes GC/native/driver/preemption and observer overhead.','Fence submission-to-observed-readiness is separate wall latency; not GPU timestamp or CPU occupancy.','Completed target cohort only; canceled costs outside. Original full120 pixels and budget retained.'],hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in paths})
    out=folder/'target-output-analysis.json'
    with out.open('x',encoding='utf-8')as f:json.dump(record,f,indent=2)
    print(json.dumps(dict(path=str(out),outputParts=record['outputParts'],remainder=record['acquireRemainder'],newOutputTargets=record['newOutputTargets'],animationFenceReadiness=record['animationFenceReadiness'],negativeControls=controls)))
