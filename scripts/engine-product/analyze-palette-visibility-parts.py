"""Nested wall-cost conservation, controls and complete original window checks."""
import ast
import copy
import json
import pathlib
import subprocess
import sys
import tempfile

root=pathlib.Path.cwd();source=root/'scripts/engine-product/analyze-current-main-gpu-phases.py'
code=source.read_text(encoding='utf8');assert code.count('N08-CURRENT-MAIN-GPU-PHASES.json')==1
generated=pathlib.Path(tempfile.mkdtemp(prefix='palette-visibility-part-analysis-',dir=root/'artifacts/engine-product/N08'))/'base.py'
generated.write_text(code.replace('N08-CURRENT-MAIN-GPU-PHASES.json','N08-PALETTE-VISIBILITY-PARTS.json'),encoding='utf8')
raw_path=pathlib.Path(sys.argv[1]).resolve();gate_path=pathlib.Path(sys.argv[2]).resolve()
subprocess.run([sys.executable,'-X','utf8',str(generated),str(raw_path),str(gate_path)],check=True)
namespace={};tree=ast.parse(code)
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n,(ast.Import,ast.ImportFrom,ast.FunctionDef))],type_ignores=[]),str(source),'exec'),namespace)
read=namespace['read'];sha=namespace['sha'];stats=namespace['stats'];finite=namespace['finite']
raw=read(raw_path);base=read(raw_path.parent/'main-gpu-phases-analysis.json')
palette=['setup','actor_admission','matrix_admission','compose_pack','actor_commit','frame_commit'];visibility=['resource','matrix','frustum'];outer=['admission','palette','bounds','visibility']
def validate(rows):
    assert 0<len(rows)<=128
    for row in rows:
        c=row['subcosts'];assert row['work']['demand_requests']==128
        calls=row['work'].get('palette_part_calls',0);assert calls in (0,1)
        names=['demand_part_'+n for n in outer]+['demand_visibility_'+n for n in visibility]+['demand_outer']
        if calls:names+=['palette_part_'+n for n in palette]
        else:assert not any('palette_part_'+n in c for n in palette)
        for name in names:assert finite(c[name]) and c[name]>=0
        assert sum(c.get('palette_part_'+n,0) for n in palette)<=c['demand_part_palette']+.002
        assert sum(c['demand_visibility_'+n] for n in visibility)<=c['demand_part_visibility']+.002
        assert sum(c['demand_part_'+n] for n in outer)<=c['demand_outer']+.002
        assert c['demand_outer']<=row['phases']['resources_camera']+.002
    return rows
rows=validate([r for r in raw['mainGpuPhases']['cpu'] if not r['work'].get('retained_picture')]);negative=[]
for name,edit in [
    ('missing-visibility',lambda rs:rs[0]['subcosts'].pop('demand_visibility_frustum')),
    ('negative-matrix',lambda rs:rs[0]['subcosts'].__setitem__('demand_visibility_matrix',-1)),
    ('invalid-outer',lambda rs:rs[0]['subcosts'].__setitem__('demand_outer',float('nan'))),
    ('visibility-exceeds-parent',lambda rs:rs[0]['subcosts'].__setitem__('demand_visibility_frustum',rs[0]['subcosts']['demand_part_visibility']+1)),
    ('palette-exceeds-parent',lambda rs:rs[0]['subcosts'].__setitem__('palette_part_compose_pack',rs[0]['subcosts']['demand_part_palette']+1)),
    ('invalid-palette-call-count',lambda rs:rs[0]['work'].__setitem__('palette_part_calls',2)),
    ('wrong-request-cohort',lambda rs:rs[0]['work'].__setitem__('demand_requests',0)),
]:
    altered=copy.deepcopy(rows);edit(altered)
    try:validate(altered)
    except (KeyError,AssertionError):negative.append(name)
    else:raise AssertionError(name)
groups=lambda names,prefix:{n:stats([r['subcosts'].get(prefix+n,0) for r in rows]) for n in names}
residual=lambda names,prefix,parent:stats([r['subcosts'][parent]-sum(r['subcosts'].get(prefix+n,0) for n in names) for r in rows])
method_path=raw_path.parent.parent/'method.json';method=read(method_path)
contract=root/'docs/development/contracts/N08-PALETTE-VISIBILITY-PARTS.json';spec=read(contract);assert len(method['edits'])==spec['expectedMethodEdits']
hashes=dict(base['hashes'])
for p,h in hashes.items():assert sha(p)==h,p
for p,h in spec['sourceHashes'].items():assert sha(p)==h,p;hashes[p]=h
for p in (source,generated,raw_path.parent/'main-gpu-phases-analysis.json',method_path,contract,pathlib.Path(__file__).resolve()):hashes[str(p)]=sha(p)
result=dict(identity='n08-palette-visibility-part-analysis/1',status='NESTED_PALETTE_AND_VISIBILITY_PARTS_VALIDATED',qualification='NOT_RUN',
    rows=len(rows),palettePreparedRows=sum(r['work'].get('palette_part_calls',0) for r in rows),retainedPictureRows=len(raw['mainGpuPhases']['cpu'])-len(rows),
    palette=groups(palette,'palette_part_'),visibility=groups(visibility,'demand_visibility_'),demand=groups(outer,'demand_part_'),
    paletteResidual=residual(palette,'palette_part_','demand_part_palette'),visibilityResidual=residual(visibility,'demand_visibility_','demand_part_visibility'),
    resourcesCamera=base['cpu']['phases']['resources_camera'],activeCpu=base['cpu']['elapsed'],hardware=base['hardware'],fullWindow=base['fullWindow'],gpuRetirement=base['gpuRetirement'],retirement=base['retirement'],
    negativeControls=negative,originalPhaseControls=base['negativeControls'],originalClockControls=base['originalClockNegativeControls'],productionChanged=False,
    limitations=['Synchronous wall scopes include GC, driver/browser waits and preemption, not instruction self CPU. Per-actor and per-request timers/wrappers add overhead; no subtraction or ordinary-performance claim.',
        'Matrix admission includes complete copy, finite/affine/inverse/overflow validation. Compose/pack includes matrix arithmetic, f32 checks, typed-array packing and allocations.',
        'Visibility frustum includes version/key/cache/oracle work; matrix scope includes its own existing diagnostics. Nested scopes and parent scopes must not be added.',
        'CPU tail128 cohort differs from4200callback and GPU query cohorts. Palette cache-hit rows have explicit zero work; same-row residuals precede statistics.',
        'No full frame/input/physical-display qualification or temporal flicker verification.'],hashes=hashes)
out=raw_path.parent/'palette-visibility-part-analysis.json'
with out.open('x',encoding='utf8') as f:json.dump(result,f,indent=2);f.write('\n')
print(json.dumps({k:result[k] for k in ('rows','palettePreparedRows','palette','visibility','demand','paletteResidual','visibilityResidual')}))
