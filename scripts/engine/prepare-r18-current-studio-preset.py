"""Reuse one immutable candidate; isolate outputs for each additional preset."""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
def read(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def write(p,v):
    with Path(p).open('x',encoding='utf8') as f:json.dump(v,f,indent=2)
def replace(code,before,after):
    assert code.count(before)==1,before
    return code.replace(before,after)

parent=Path(sys.argv[1]).resolve();preset=sys.argv[2]
assert parent.is_relative_to(ROOT/'artifacts/engine-functional/r18-studio-phases')
assert preset in ['2d','3d']
prior=read(parent/'prepared.json')
assert len(prior['currentNativeReplacements'])==2
assert read(parent/'renderer-review.json')['recoveries']==5
for p,h in prior['bindings'].items():assert sha(p)==h,p
out=Path(tempfile.mkdtemp(prefix='current-'+preset+'-',dir=parent.parent))
wrapper=replace((parent/'main.mjs').read_text(),json.dumps(str(parent/'phases.json')),json.dumps(str(out/'phases.json')))
(out/'main.mjs').write_text(wrapper,encoding='utf8')
actor=replace((parent/'actor.mjs').read_text(),json.dumps(str(parent/'main.mjs')),json.dumps(str(out/'main.mjs')))
actor=replace(actor,"const jobs=(preflight?['mixed']:selectedPreset?[selectedPreset]:profile.presets).map(preset=>{", "assert(preflight&&selectedPreset==="+json.dumps(preset)+");\nconst jobs=(preflight?[selectedPreset]:profile.presets).map(preset=>{")
(out/'actor.mjs').write_text(actor,encoding='utf8')
for name in ['edits.json','worker-edits.json','ui-edits.json','renderer-edits.json']:
    shutil.copyfile(parent/name,out/name)
bindings=dict(prior['bindings'])
for p in [Path(__file__).resolve(),parent/'prepared.json',parent/'renderer-review.json',*out.iterdir()]:
    if p.is_file():bindings[str(p)]=sha(p)
record={**prior,'actor':str(out/'actor.mjs'),'phaseOutput':str(out/'phases.json'),'bindings':bindings,'selectedPreset':preset,
        'scope':prior['scope']+' Additional '+preset+' window, same current installation/bundles and all original recovery assertions; separate process/output, no long-duration or numerical qualification.'}
write(out/'prepared.json',record)
print(json.dumps(dict(prepared=str(out/'prepared.json'),actor=record['actor'],profile=record['profile'],preset=preset)))
