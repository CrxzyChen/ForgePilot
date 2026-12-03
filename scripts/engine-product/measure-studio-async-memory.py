"""The fixed native-root matrix with parity-checked asynchronous actor writes."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

ROOT=Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
args=sys.argv[1:6];io_gate,work_gate=map(lambda p:Path(p).resolve(),sys.argv[6:8])
out=Path(tempfile.mkdtemp(prefix='studio-async-memory-method-',dir=ROOT/'artifacts/engine-product/N08'))
def failed(kind,value,trace):
    (out/'failure.json').write_text(json.dumps(dict(status='FAIL',error=''.join(traceback.format_exception(kind,value,trace))),indent=2),encoding='utf8')
    sys.__excepthook__(kind,value,trace)
sys.excepthook=failed
extra={}
for path,count,scope in [(io_gate,4,'OBSERVER_IO_CHECK_NOT_WORKLOAD_QUALIFICATION'),(work_gate,1,'DELAYED_OBSERVER_IO_FUNCTIONAL_NOT_MEMORY_QUALIFICATION')]:
    gate=read(path);assert gate['status']=='PASS' and gate['scope']==scope and len(gate['cases'])==count
    assert all(c['status']=='PASS' for c in gate['cases'])
    for k in ['failures','skips','changedInputs']:assert gate[k]==[]
    for p,h in {str(path):sha(path),**gate['hashes'],**gate['artifactHashes']}.items():assert sha(p)==h,p;extra[p]=h
detail=read(work_gate)['cases'][0]['details']
assert detail['cycles']==3 and detail['frames']==360 and detail['staticPixelPairs']==6 and detail['controlledWriteMs']>=190
original_path=ROOT/'scripts/engine-product/measure-studio-startup-memory.py'
original=original_path.read_text(encoding='utf8');source=original;edits=[]
def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))
change('\nROOT = Path(__file__).resolve().parents[2]\n','\nROOT = Path('+repr(str(ROOT))+')\n')
change("prefix='startup-memory-method-'", "prefix='startup-async-memory-method-'")
change("    reverse = probe\"\"\")", """    io_original=directory/'observer-before-async.mjs';io_original.write_text(probe,encoding='utf8',newline=chr(10))
    io_method=directory/'observer-async-method.json'
    subprocess.run([candidate['node'],str(ROOT/'scripts/engine-product/specialize-studio-observer-async.mjs'),str(io_original),str(io_method)],check=True,capture_output=True)
    io=read(io_method);assert io['controlledDelay'] is False
    edits.extend(io['edits']);probe=io['source']
    hashes[str(io_original)]=sha(io_original);hashes[str(io_method)]=sha(io_method)
    reverse = probe\"\"\")""")
# Freeze the exact changed collector and all precollection checks, in addition
# to the original startup identity/admission and full numeric kernel bindings.
needle="for p,h in hashes.items(): assert sha(p)==h,p"
extra.update({str(p):sha(p) for p in [Path(__file__).resolve(),ROOT/'scripts/engine-product/specialize-studio-observer-async.mjs',ROOT/'scripts/engine-product/studio-observer-async-io.mjs',ROOT/'scripts/engine-product/studio-observer-async-writer.mjs',ROOT/'docs/development/contracts/N08-STUDIO-OBSERVER-ASYNC-IO.md']})
extra_path=out/'inputs.json'
extra_expression="ROOT/"+repr(extra_path.relative_to(ROOT).as_posix())
change(needle,"extra_path="+extra_expression+"\nhashes.update(read(extra_path));hashes[str(extra_path)]=sha(extra_path)\n"+needle)
change("observer_paths += [Path(numeric.__file__)","observer_paths += [ROOT/'scripts/engine-product/studio-observer-async-writer.mjs',ROOT/'scripts/engine-product/studio-observer-async-io.mjs',Path(numeric.__file__)")
change("run=subprocess.run([sys.executable,'-X','utf8',str(entry),str(candidate),str(method),'--bounded-observer-parity',str(parity)],cwd=ROOT,creationflags=subprocess.CREATE_NO_WINDOW)", """run=subprocess.Popen([sys.executable,'-X','utf8',str(entry),str(candidate),str(method),'--bounded-observer-parity',str(parity)],cwd=ROOT,creationflags=subprocess.CREATE_NO_WINDOW,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8')
with (out/'matrix-output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout:log.write(line);log.flush();print(line,end='',flush=True)
run.wait()""")
reverse=source
for edit in reversed(edits):
    assert reverse.count(edit['after'])==1
    reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'startup.py';entry.write_text(source,encoding='utf8')
(out/'method.json').write_text(json.dumps(dict(identity='studio-async-memory-method/1',original=str(original_path),originalSha256=sha(original_path),edits=edits,generated=str(entry),generatedSha256=sha(entry),workloadChanged=False,qualification='NOT_RUN'),indent=2),encoding='utf8')
for p in [entry,out/'method.json']:extra[str(p)]=sha(p)
extra_path.write_text(json.dumps(extra,indent=2),encoding='utf8')
run=subprocess.Popen([sys.executable,'-X','utf8',str(entry),*args],cwd=ROOT,creationflags=subprocess.CREATE_NO_WINDOW,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8')
with (out/'startup-output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout:log.write(line);log.flush();print(line,end='',flush=True)
run.wait()
print(json.dumps(dict(method=str(out/'method.json'),exit=run.returncode)),flush=True)
sys.exit(run.returncode)
