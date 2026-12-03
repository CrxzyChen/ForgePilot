"""Current failed 2D/3D control stages; preserve the maintained full workload."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
ORIGINAL = ROOT / 'scripts/engine/r17-control-memory-diagnostic-preload.mjs'
CONTRACT = ROOT / 'docs/development/contracts/N08-CONTROL-MEMORY-ATTRIBUTION.json'
COLLECTOR = ROOT / 'scripts/engine/measure-r17-control-memory.py'
base = ROOT / 'artifacts/engine-product/N08'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='control-allocation-', dir=base))
(out / 'controls').mkdir()
source = ORIGINAL.read_text(encoding='utf8')
changes = []


def replace(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    changes.append(dict(before=before, after=after))


replace("basename(dirname(project))==='mixed'", "['2d','3d'].includes(basename(dirname(project)))")
replace("docs/testing/R17-MIXED-CONTROL-MEMORY-DIAGNOSTIC-v1.json", CONTRACT.relative_to(ROOT).as_posix())
replace("e.preset==='mixed' && e.phase==='measured' && e.direction==='restore'", "e.preset===basename(dirname(project)) && e.phase==='measured' && ['forward','restore'].includes(e.direction)")
replace("{samplingInterval:limits.samplingIntervalBytes}", "{samplingInterval:limits.samplingIntervalBytes,includeObjectsCollectedByMajorGC:false,includeObjectsCollectedByMinorGC:false}")
preload = out / 'preload.mjs'
preload.write_text(source, encoding='utf8')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
inputs = [Path(__file__).resolve(), ORIGINAL, CONTRACT, COLLECTOR, preload,
          ROOT/'scripts/engine/measure-r17-control-phases-v2.mjs', ROOT/'scripts/engine/r17-control-memory-actor.mjs']
hashes = {str(p): sha(p) for p in inputs}
(out/'method.json').write_text(json.dumps(dict(identity='engine-control-memory-attribution/1', changes=changes,
    hashes=hashes, qualification='NOT_RUN'), indent=2)+'\n', encoding='utf8')
env = {**os.environ, 'AIGAME_R17_MEMORY_DIAGNOSTIC_DIR': str(out/'controls')}
env['NODE_OPTIONS'] = ' '.join(filter(None, [env.get('NODE_OPTIONS', ''), '--import='+preload.as_uri()]))
lines = []
print(json.dumps(dict(output=str(out), qualification='NOT_RUN')), flush=True)
with (out/'collector-output.txt').open('w', encoding='utf8') as log:
    child = subprocess.Popen([sys.executable, '-X', 'utf8', str(COLLECTOR), 'source', '--memory-v3'],
        cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
    for line in child.stdout:
        log.write(line); log.flush(); print(line.strip(), flush=True); lines.append(line)
    code = child.wait()
diagnostics = [json.loads(p.read_text(encoding='utf8')) for p in (out/'controls').glob('*/result.json')]
collectors = []
for line in lines:
    try:
        value = json.loads(line)
        if 'path' in value and 'coverage' in value:
            collectors.append(value)
    except ValueError:
        pass
changed = [p for p, expected in hashes.items() if sha(p) != expected]
valid = (code == 0 and len(collectors) == 1 and len(diagnostics) == 2 and not changed
         and {Path(d['project']).parent.name for d in diagnostics} == {'2d','3d'}
         and all(d['status'] == 'RECORDED_DIAGNOSTIC' for d in diagnostics))
result = dict(identity='engine-control-memory-attribution/1', status='RECORDED_DIAGNOSTIC' if valid else 'INCOMPLETE',
    exitCode=code, collectors=collectors, diagnostics=diagnostics, changedInputs=changed, hashes=hashes,
    qualification='NOT_RUN', artifactHashes={str(p): sha(p) for p in out.rglob('*') if p.is_file()})
(out/'result.json').write_text(json.dumps(result, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out/'result.json'), status=result['status'])), flush=True)
sys.exit(0 if valid else 1)
