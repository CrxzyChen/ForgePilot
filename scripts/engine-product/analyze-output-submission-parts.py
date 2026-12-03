"""Partition fresh submission and retain held-output cohort separately."""
import copy,hashlib,json,sys
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec
spec=spec_from_file_location('output_parts',Path(__file__).with_name('analyze-target-output-parts.py'))
parent=module_from_spec(spec);spec.loader.exec_module(parent)
read=parent.read;stats=parent.parent.stats
names=['setup','deformation','gather','certificate']
def analyze(raw,costs,instances):
    result=parent.analyze(raw,costs,instances)
    fresh=[r for r in result['rows']if r['work']['output_new']]
    assert fresh
    for row in fresh:
        sub=row['subcosts'];parts={n:sub['output_submit_'+n]for n in names}
        assert len([n for n in sub if n.startswith('output_submit_')])==4
        residual=sub['output_part_submission']-sum(parts.values());assert residual>=-.001
        row.update(submissionParts=parts,submissionRemainderMs=residual)
    result['submissionParts']={n:stats([r['submissionParts'][n]for r in fresh])for n in names}
    result['submissionRemainder']=stats([r['submissionRemainderMs']for r in fresh])
    result['cohorts']={}
    for key,rows in [('fresh',fresh),('held',[r for r in result['rows']if not r['work']['output_new']])]:
        result['cohorts'][key]=dict(targets=len(rows),acquire=stats([r['subcosts']['selected_output_acquire']for r in rows]),parts={n:stats([r['outputParts'][n]for r in rows])for n in parent.names})
    return result
if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve();raw=read(folder/'result.json');costpath=Path(raw['targetPreparationCosts']['path']);costs=read(costpath);instances=read(folder/'presentation-instances-analysis.json')
    result=analyze(raw,costs,instances);controls=[]
    for name,change in [
      ('missing-submission-part',lambda c:[r['subcosts'].pop('output_submit_deformation',None)for r in c]),
      ('negative-submission-part',lambda c:[r['subcosts'].__setitem__('output_submit_deformation',-1)for r in c]),
      ('nonfinite-submission-part',lambda c:[r['subcosts'].__setitem__('output_submit_deformation',float('inf'))for r in c]),
      ('false-submission-conservation',lambda c:[r['subcosts'].__setitem__('output_submit_deformation',1000)for r in c]),
      ('unknown-submission-part',lambda c:[r['subcosts'].__setitem__('output_submit_unknown',0)for r in c])]:
        changed=copy.deepcopy(costs);change(changed)
        try:analyze(raw,changed,instances)
        except (AssertionError,KeyError):controls.append(dict(name=name,status='REJECTED'))
        else:raise AssertionError(name)
    paths=[folder/'result.json',costpath,folder/'presentation-instances-analysis.json',Path(__file__).resolve(),Path(parent.__file__).resolve(),Path('docs/development/contracts/N08-OUTPUT-SUBMISSION-PARTS.json').resolve()]
    record=dict(identity='n08-output-submission-analysis/1',status='ALL20_EXACT_INSTANCE_FRESH_SUBMISSION_PARTITION',productionChanged=False,qualification='NOT_RUN',**result,negativeControls=controls,limitations=['Submission wall durations include GPU command/driver waits; not GPU timestamp or CPU occupancy.','Fresh and held cohorts separate; no cross-run timing subtraction.'],hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in paths})
    out=folder/'output-submission-analysis.json'
    with out.open('x',encoding='utf-8')as f:json.dump(record,f,indent=2)
    print(json.dumps(dict(path=str(out),submissionParts=record['submissionParts'],remainder=record['submissionRemainder'],cohorts=record['cohorts'],negativeControls=controls)))
