"""Preserve the fixed matrix; add the actual native root and explicit admission."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
candidate, method, build, parity, preflight = map(lambda p: Path(p).resolve(),sys.argv[1:6])
out = Path(tempfile.mkdtemp(prefix='startup-memory-method-',dir=ROOT/'artifacts/engine-product/N08'))
def failed(kind,value,trace):
    (out/'failure.json').write_text(json.dumps(dict(status='FAIL',error=''.join(traceback.format_exception(kind,value,trace))),indent=2),encoding='utf8')
    sys.__excepthook__(kind,value,trace)
sys.excepthook=failed
original_path=ROOT/'scripts/engine-product/measure-studio-memory-candidate.py'
original=original_path.read_text(encoding='utf8');source=original;edits=[]
def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))
change('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path('+repr(str(ROOT))+')')
change('import r16_memory_v3_adapter as numeric', "sys.path.insert(0,str(ROOT/'scripts/engine-product'))\nimport studio_startup_memory as numeric")
change("prefix='studio-memory-matrix-'", "prefix='studio-startup-memory-matrix-'")
change("for p, h in hashes.items(): assert sha(p) == h, p", """build_path=Path(BUILD)
build=read(build_path)
assert build['status']=='BUILT_NOT_QUALIFIED'
assert sha(build['executable'])==build['binarySha256']
hashes.update(build['hashes'])
for p in [build_path,Path(build['executable']),ROOT/'scripts/engine-product/studio_startup_memory.py',ROOT/'scripts/engine-product/native-control-identity.py',ROOT/'scripts/engine-product/measure-studio-startup-memory.py',ROOT/'scripts/engine-product/measure-studio-memory-candidate.py',ROOT/'scripts/engine/r16_process_lifecycle.py',ROOT/'scripts/engine/r16_memory_v3_adapter.py',ROOT/'scripts/engine/memory_profile_v3.py',ROOT/'scripts/engine/review-r16-memory-reference.py',numeric.CONTRACT,Path(SPECIALIZATION)]: hashes[str(p)]=sha(p)
preflight_path=Path(PREFLIGHT);preflight=read(preflight_path)
assert preflight['status']=='PASS' and len(preflight['cases'])==17 and all(c['status']=='PASS' for c in preflight['cases'])
assert preflight['failures']==[] and preflight['skips']==[]
hashes[str(preflight_path)]=sha(preflight_path)
hashes.update(preflight['hashes']);hashes.update(preflight['artifactHashes'])
for p,h in hashes.items(): assert sha(p)==h,p""".replace('BUILD',repr(str(build))).replace('PREFLIGHT',repr(str(preflight))).replace('SPECIALIZATION',repr(str(out/'method.json'))))
runner_edits=[
    ('def run_window(row,cfg):', 'import studio_startup_memory as startup_memory\n\ndef run_window(row,cfg):'),
    ("Launcher([cfg['electron'],row['entry']],ROOT,env,directory/'process.log')", "Launcher([cfg['bootstrap'],'--development',cfg['electron'],row['entry']],ROOT,env,directory/'process.log')"),
    ("target=directory/'timeline';monitor=", "launch['rootImage']=startup_memory.capture_root(child.pid,child.birth,cfg['bootstrap'])\n   target=directory/'timeline';monitor="),
    ("deadline=time.monotonic()+1200;last_count=-1", "wait(directory/'startup-policy.json',child,20)\n   launch['runtimeBinding']=startup_memory.capture_runtime(launch,cfg['electron'],directory/'startup-policy.json')\n   write(directory/'launch.json',launch)\n   deadline=time.monotonic()+1200;last_count=-1"),
    ("'scripts/engine/evaluate-r16-memory-lifecycle.py'", "'scripts/engine-product/studio_startup_memory.py'")]
change("runner_path = out/'runner.py';", 'for before,after in '+repr(runner_edits)+":\n    assert source.count(before)==1,before\n    source=source.replace(before,after);changes.append(dict(before=before,after=after))\nrunner_path = out/'runner.py';")
change("    reverse = probe", """    bootstrap_edits=[('String(process.pid),...(rootBirth?', 'String(Number(process.env.AIGAME_STUDIO_BOOTSTRAP_PID)),...(rootBirth?')]
    prefix="import {writeFileSync as writeStartup} from 'node:fs';\\nwriteStartup("+json.dumps(str(directory/'startup-policy.json'))+",JSON.stringify({pid:process.pid,parent:process.ppid,bootstrapPid:process.env.AIGAME_STUDIO_BOOTSTRAP_PID,executable:process.execPath,flags:app.commandLine.getSwitchValue('js-flags'),versions:process.versions}));\\n"
    for before,after in bootstrap_edits:
        assert probe.count(before)==1,before
        probe=probe.replace(before,after);edits.append(dict(before=before,after=after))
    # Add the prefix as an exact replacement so the entire actor reverses to its original.
    before=probe;probe=prefix+probe;edits.append(dict(before=before,after=probe))
    reverse = probe""")
change("assertionsChanged=False))", "assertionsChanged=False,startupBoundaryScope='Bootstrap root with original Electron parent metrics preserved'))")
change("dict(hashes=candidate['sources'])", "dict(hashes={**candidate['sources'],**build['hashes']})")
change("dict(hashes=candidate['binaries'])", "dict(hashes={**candidate['binaries'],build['executable']:build['binarySha256']})")
change("active = policy.load_active_policy()", "observer_paths += [Path(numeric.__file__), Path(numeric.image_reader.__file__), Path(numeric.lifecycle.__file__), Path(numeric.prior.__file__), Path(numeric.prior.numeric.__file__), Path(numeric.binding.reference.__file__)]\nactive = policy.load_active_policy()")
change("nurserySemiSpaceMiB=4, qualification='NOT_RUN'", "nurserySemiSpaceMiB=4,bootstrap=policy.reference(build['executable']),runtime=policy.reference(candidate['electron']),qualification='NOT_RUN'")
change("identity='r16-memory-v3-method/1'", "identity='engine-studio-startup-memory-method/1'")
change("electron=candidate['electron'],node=candidate['node']", "electron=candidate['electron'],bootstrap=build['executable'],node=candidate['node']")
change("identity='r16-memory-v3-input/1'", "identity='engine-studio-startup-memory-input/1'")
change("identity='engine-studio-memory-matrix/1'", "identity='engine-studio-startup-memory-matrix/1'")
reverse=source
for edit in reversed(edits):
    assert reverse.count(edit['after'])==1
    reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'matrix.py';entry.write_text(source,encoding='utf8')
(out/'method.json').write_text(json.dumps(dict(identity='studio-startup-memory-specialization/1',original=str(original_path),originalSha256=sha(original_path),generated=str(entry),generatedSha256=sha(entry),edits=edits,workloadChanged=False,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.run([sys.executable,'-X','utf8',str(entry),str(candidate),str(method),'--bounded-observer-parity',str(parity)],cwd=ROOT,creationflags=subprocess.CREATE_NO_WINDOW)
print(json.dumps(dict(method=str(out/'method.json'),exit=run.returncode)),flush=True)
sys.exit(run.returncode)
