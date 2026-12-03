"""Sequential active-clock resource parts and separate synchronous preflight."""
import ast
import copy
import json
import pathlib
import subprocess
import sys
import tempfile

root=pathlib.Path.cwd();source=root/'scripts/engine-product/analyze-current-main-gpu-phases.py'
code=source.read_text(encoding='utf8');assert code.count('N08-CURRENT-MAIN-GPU-PHASES.json')==1
generated=pathlib.Path(tempfile.mkdtemp(prefix='resource-preparation-part-analysis-',dir=root/'artifacts/engine-product/N08'))/'base.py'
generated.write_text(code.replace('N08-CURRENT-MAIN-GPU-PHASES.json','N08-RESOURCE-PREPARATION-PARTS.json'),encoding='utf8')
raw_path=pathlib.Path(sys.argv[1]).resolve();gate_path=pathlib.Path(sys.argv[2]).resolve()
subprocess.run([sys.executable,'-X','utf8',str(generated),str(raw_path),str(gate_path)],check=True)
namespace={};tree=ast.parse(code)
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n,(ast.Import,ast.ImportFrom,ast.FunctionDef))],type_ignores=[]),str(source),'exec'),namespace)
read=namespace['read'];sha=namespace['sha'];stats=namespace['stats'];finite=namespace['finite']
raw=read(raw_path);base=read(raw_path.parent/'main-gpu-phases-analysis.json')
names=['frame_setup','camera_controls','viewport_budget','light_projection','animation_requests','controller_demand','animation_budget','animation_prepare']
def validate(rows):
    assert 0<len(rows)<=128
    for row in rows:
        costs=row['subcosts'];assert row['work']['animation_resource_requests']==128
        for name in names:
            assert finite(costs['resource_part_'+name]) and costs['resource_part_'+name]>=0
        assert finite(costs['render_preflight']) and costs['render_preflight']>=0
        summed=sum(costs['resource_part_'+name] for name in names)
        assert summed<=row['phases']['resources_camera']+.002
    return rows
rows=validate([r for r in raw['mainGpuPhases']['cpu'] if not r['work'].get('retained_picture')]);negative=[]
for name,edit in [
    ('missing-part',lambda rs:rs[0]['subcosts'].pop('resource_part_controller_demand')),
    ('negative-part',lambda rs:rs[0]['subcosts'].__setitem__('resource_part_camera_controls',-1)),
    ('invalid-preflight',lambda rs:rs[0]['subcosts'].__setitem__('render_preflight',float('nan'))),
    ('parts-exceed-parent',lambda rs:rs[0]['subcosts'].__setitem__('resource_part_animation_prepare',rs[0]['phases']['resources_camera']+1)),
    ('wrong-request-cohort',lambda rs:rs[0]['work'].__setitem__('animation_resource_requests',0)),
]:
    altered=copy.deepcopy(rows);edit(altered)
    try:validate(altered)
    except (KeyError,AssertionError):negative.append(name)
    else:raise AssertionError(name)
groups={name:stats([r['subcosts']['resource_part_'+name] for r in rows]) for name in names}
residual=[r['phases']['resources_camera']-sum(r['subcosts']['resource_part_'+name] for name in names) for r in rows]
method_path=raw_path.parent.parent/'method.json';method=read(method_path);assert len(method['edits'])==18
assert len([e for e in method['edits'] if pathlib.Path(e['path']).name=='webgl3d-renderer.ts'])==14
contract=root/'docs/development/contracts/N08-RESOURCE-PREPARATION-PARTS.json';spec=read(contract);hashes=dict(base['hashes'])
for p,h in hashes.items():assert sha(p)==h,p
for p,h in spec['sourceHashes'].items():assert sha(p)==h,p;hashes[p]=h
for p in (source,generated,raw_path.parent/'main-gpu-phases-analysis.json',method_path,contract,pathlib.Path(__file__).resolve()):hashes[str(p)]=sha(p)
result=dict(identity='n08-resource-preparation-part-analysis/1',status='SEQUENTIAL_RESOURCE_PREPARATION_PARTS_VALIDATED',qualification='NOT_RUN',
    rows=len(rows),retainedPictureRows=len(raw['mainGpuPhases']['cpu'])-len(rows),parts=groups,
    preflight=stats([r['subcosts']['render_preflight'] for r in rows]),resourcesCamera=base['cpu']['phases']['resources_camera'],
    activeCpu=base['cpu']['elapsed'],activePlusPreflight=stats([r['elapsedMs']+r['subcosts']['render_preflight'] for r in rows]),
    resourceResidual=stats(residual),resourceCoveredFraction=1-sum(residual)/sum(r['phases']['resources_camera'] for r in rows),
    hardware=base['hardware'],fullWindow=base['fullWindow'],gpuRetirement=base['gpuRetirement'],retirement=base['retirement'],
    negativeControls=negative,originalPhaseControls=base['negativeControls'],originalClockControls=base['originalClockNegativeControls'],productionChanged=False,
    limitations=['Parts are sequential within resources_camera and use the same active clock, excluding explicitly paused asynchronous yields. They still include GC, driver stalls, scheduling/preemption and observer overhead; not instruction-level CPU self time.',
        'Preflight is separate and precedes observer.begin; it includes material validation, canvas/context checks and their wall delays. Do not add it into resources_camera or count it twice.',
        'The terminal128row CPU cohort differs from the4200callback and GPU query windows. Per-frame sums precede percentiles; original overshoot/failure boundaries remain recorded.',
        'No production optimization or complete frame/input/physical-present qualification is claimed.'],hashes=hashes)
out=raw_path.parent/'resource-preparation-part-analysis.json'
with out.open('x',encoding='utf8') as f:json.dump(result,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),rows=len(rows),parts=groups,preflight=result['preflight'],resources=result['resourcesCamera'],coverage=result['resourceCoveredFraction'])))
