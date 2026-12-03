"""Reversible short actual-entry trace specialization, preserving original checks."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
original_path = ROOT/'scripts/engine-product/check-studio-startup-workbench.py'
source = original = original_path.read_text(encoding='utf8')
out = Path(tempfile.mkdtemp(prefix='paint-trace-method-', dir=ROOT/'artifacts/engine-product/N08'))
edits = []

def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))

change('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path('+repr(str(ROOT))+')')
change("prefix='startup-workbench-'", "prefix='paint-trace-'")
change("'studio-startup-workbench', 'ACTUAL_BOOTSTRAP_WORKBENCH_FUNCTIONAL_NOT_MEMORY_QUALIFICATION'", "'studio-paint-invalidation', 'SHORT_PAINT_DIAGNOSTIC_NOT_QUALIFICATION'")
hook = r'''
client_path=ROOT/'scripts/engine-product/studio-observer-isolate-client.mjs'
client_original=client_path.read_text(encoding='utf8');client_source=client_original;client_edits=[]
def client_change(before,after):
    global client_source
    assert client_source.count(before)==1,before
    client_source=client_source.replace(before,after);client_edits.append(dict(before=before,after=after))
client_change('const consoleErrors = [];','const consoleErrors = [];const listeners=new Set();')
client_change('if (message.id === undefined) return;', 'if (message.id === undefined) {for(const listener of listeners)listener(undefined,message.method,message.params);return;}')
client_change('sendCommand: cdp }','sendCommand: cdp, on(event, listener){assert.equal(event,"message");listeners.add(listener);},off(event,listener){assert.equal(event,"message");listeners.delete(listener);} }')
client=out/'trace-client.mjs';client.write_text(client_source,encoding='utf8')
worker=out/'worker.mjs';worker_original=worker.read_text(encoding='utf8');worker_source=worker_original;worker_edits=[]
def worker_change(before,after):
    global worker_source
    assert worker_source.count(before)==1,before
    worker_source=worker_source.replace(before,after);worker_edits.append(dict(before=before,after=after))
helper=ROOT/'scripts/engine-product/studio-paint-invalidation.mjs'
worker_change(json.dumps(client_path.as_uri()),json.dumps(client.as_uri()))
worker_change('async function probe(){', 'import {createPaintInvalidationTrace} from '+json.dumps(helper.as_uri())+';const paintTrace=createPaintInvalidationTrace(out,win.webContents.debugger);'+chr(10)+'async function probe(){')
worker_change('for(let frame=0;frame<120;frame++){','for(let frame=0;frame<120;frame++){if(frame===20||frame===80)await paintTrace.start(cycle,frame);')
worker_change("if(frame%30===29)write(","if(frame===31||frame===91)await paintTrace.stop();if(frame%30===29)write(")
for original_text,changed,changes in [(client_original,client_source,client_edits),(worker_original,worker_source,worker_edits)]:
    for e in reversed(changes):
        assert changed.count(e['after'])==1
        changed=changed.replace(e['after'],e['before'])
    assert changed==original_text
worker.write_text(worker_source,encoding='utf8')
trace_method=out/'trace-method.json'
trace_method.write_text(json.dumps(dict(client=str(client_path),clientSha256=sha(client_path),clientEdits=client_edits,workerEdits=worker_edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
for p in [client_path,client,worker,helper,trace_method,ROOT/'docs/development/contracts/N08-STUDIO-PAINT-INVALIDATION.json']:
    method['hashes'][str(p)]=sha(p)
'''
change("entry = Path(method['entry'])",hook+"\nentry = Path(method['entry'])")
change("    const cycles = read(join(out, 'cycles.json'));\"\"\")", """    const traces=read(join(out,'paint-traces.json'));assert.equal(traces.rows.length,6);
    for(const row of traces.rows){assert.equal(row.status,'SEALED');assert(row.bytes>0);const events=read(join(out,row.stem+'-trace.json')).traceEvents;assert(events.some(e=>e.name==='Paint'));}
    const cycles = read(join(out, 'cycles.json'));\"\"\")""")
change('counters,transport,startup,bootstrapPid:child.pid','counters,transport,startup,traces,bootstrapPid:child.pid')
change('for p in [Path(__file__).resolve(),build_path,','for p in ['+','.join('Path('+repr(str(p))+')' for p in [Path(__file__).resolve(),original_path,out/'method.json'])+',Path(__file__).resolve(),build_path,')
reverse=source
for e in reversed(edits):
    assert reverse.count(e['after'])==1
    reverse=reverse.replace(e['after'],e['before'])
assert reverse==original
entry=out/'driver.py';entry.write_text(source,encoding='utf8')
compile(source,str(entry),'exec')
(out/'method.json').write_text(json.dumps(dict(original=str(original_path),sha256=sha(original_path),edits=edits,generatedSha256=sha(entry),qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.run([sys.executable,'-X','utf8',str(entry),*sys.argv[1:]],cwd=ROOT,capture_output=True,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode,stdout=run.stdout,stderr=run.stderr),indent=2),encoding='utf8')
print(run.stdout);print(run.stderr,file=sys.stderr);print(json.dumps(dict(method=str(out/'method.json'),exit=run.returncode)))
sys.exit(run.returncode)
