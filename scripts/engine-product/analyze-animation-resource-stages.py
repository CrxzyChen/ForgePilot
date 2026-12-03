"""Whole caller-loop upper bounds for repeated animation resource-key work."""
import ast
import copy
import hashlib
import json
import pathlib
import subprocess
import sys
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
source=root/'scripts/engine-product/analyze-current-main-gpu-phases.py'
text=source.read_text(encoding='utf8')
assert text.count('N08-CURRENT-MAIN-GPU-PHASES.json')==1
generated=pathlib.Path(tempfile.mkdtemp(prefix='animation-resource-stage-analysis-',dir=base))/'base.py'
generated.write_text(text.replace('N08-CURRENT-MAIN-GPU-PHASES.json','N08-ANIMATION-RESOURCE-STAGES.json'),encoding='utf8')
raw_path=pathlib.Path(sys.argv[1]).resolve();gate_path=pathlib.Path(sys.argv[2]).resolve()
subprocess.run([sys.executable,'-X','utf8',str(generated),str(raw_path),str(gate_path)],check=True)
namespace={};tree=ast.parse(text)
pure=ast.Module(body=[n for n in tree.body if isinstance(n,(ast.Import,ast.ImportFrom,ast.FunctionDef))],type_ignores=[])
exec(compile(pure,str(source),'exec'),namespace)
read=namespace['read'];sha=namespace['sha'];stats=namespace['stats'];finite=namespace['finite']
raw=read(raw_path);original=read(raw_path.parent/'main-gpu-phases-analysis.json')
def validate(rows):
    assert 0<len(rows)<=128
    for row in rows:
        costs=row['subcosts'];work=row['work']
        assert work['animation_resource_requests']==128
        for name in ('animation_resource_requests','animation_resource_budget'):
            assert name in costs and finite(costs[name]) and costs[name]>=0
        assert costs['animation_resource_requests']+costs['animation_resource_budget']<=row['phases']['resources_camera']+.002
    return rows
rows=validate([r for r in raw['mainGpuPhases']['cpu'] if not r['work'].get('retained_picture')])
negative=[]
for name,edit in [
    ('missing-budget-stage',lambda r:r[0]['subcosts'].pop('animation_resource_budget')),
    ('negative-request-cost',lambda r:r[0]['subcosts'].__setitem__('animation_resource_requests',-1)),
    ('wrong-fixture-request-count',lambda r:r[0]['work'].__setitem__('animation_resource_requests',127)),
    ('caller-cost-exceeds-enclosing-phase',lambda r:r[0]['subcosts'].__setitem__('animation_resource_budget',r[0]['phases']['resources_camera']+1)),
]:
    altered=copy.deepcopy(rows);edit(altered)
    try:validate(altered)
    except (KeyError,AssertionError):negative.append(name)
    else:raise AssertionError(name)
phases={name:stats([r['subcosts'][name] for r in rows]) for name in ('animation_resource_requests','animation_resource_budget')}
combined=stats([r['subcosts']['animation_resource_requests']+r['subcosts']['animation_resource_budget'] for r in rows])
resources=stats([r['phases']['resources_camera'] for r in rows])
method_path=raw_path.parent.parent/'method.json';method=read(method_path)
assert len(method['edits'])==8
renderer_edits=[e for e in method['edits'] if pathlib.Path(e['path']).name=='webgl3d-renderer.ts'];assert len(renderer_edits)==4
contract=root/'docs/development/contracts/N08-ANIMATION-RESOURCE-STAGES.json';spec=read(contract)
hashes=dict(original['hashes'])
for p,h in hashes.items():assert sha(p)==h,p
for p,h in spec['sourceHashes'].items():assert sha(p)==h,p;hashes[p]=h
for p in (source,generated,raw_path.parent/'main-gpu-phases-analysis.json',method_path,contract,pathlib.Path(__file__).resolve()):hashes[str(p)]=sha(p)
record=dict(identity='n08-animation-resource-stage-analysis/1',status='COMPLETE_REQUEST_AND_BUDGET_LOOPS_MEASURED',qualification='NOT_RUN',
    cpuRows=len(rows),retainedPictureRows=len(raw['mainGpuPhases']['cpu'])-len(rows),requestsPerFrame=128,
    phases=phases,combinedPerFrame=combined,resourceCamera=resources,activeCpu=original['cpu']['elapsed'],
    combinedShareOfResourceCamera=sum(r['subcosts']['animation_resource_requests']+r['subcosts']['animation_resource_budget'] for r in rows)/sum(r['phases']['resources_camera'] for r in rows),
    fullWindow=original['fullWindow'],hardware=original['hardware'],gpuRetirement=original['gpuRetirement'],retirement=original['retirement'],
    originalNegativeControls=original['negativeControls'],originalClockControls=original['originalClockNegativeControls'],negativeControls=negative,
    productionChanged=False,limitations=[
        'Request scope includes filtering, resource map lookup, key construction, animation lookup and request/map insertion; budget scope includes filtering, key lookup and byte summation. Neither is key self CPU.',
        'Two new scopes do not overlap each other, but are nested in resources_camera. Their per-frame sum is computed before percentiles; never sum independent P95 values.',
        'Only terminal128 observer rows, excluding explicitly retained pictures. This is not the full4200callback cohort; the original report retains GPU/callback overshoot and all failures.',
        'Allocation profile bytes are not elapsed time. These caller durations bound the potential direct savings in these two loops, not GC or all other resource-key callers.',
        'Same ordinary production source and nonflickering strategy, with diagnostic build timers only. No input improvement, complete frame or physical scanout qualification.'],hashes=hashes)
out=raw_path.parent/'animation-resource-stage-analysis.json'
with out.open('x',encoding='utf8') as f:json.dump(record,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),cpuRows=len(rows),phases=phases,combined=combined,share=record['combinedShareOfResourceCamera'],resources=resources)))
