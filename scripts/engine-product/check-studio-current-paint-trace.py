"""Reuse bounded trace helper against the current async ordinary entry."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
base = ROOT/'scripts/engine-product/check-studio-observer-async-workbench.mjs'
helper = ROOT/'scripts/engine-product/studio-paint-invalidation.mjs'
source = original = base.read_text(encoding='utf8')
out = Path(tempfile.mkdtemp(prefix='current-paint-trace-method-', dir=ROOT/'artifacts/engine-product/N08'))
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


for module in ['./studio-observer-async-io.mjs', '../engine/evidence.ts', '../engine/lifecycle-record-writes.ts']:
    change("from '"+module+"'", 'from '+json.dumps((base.parent/module).resolve().as_uri()))
change("'studio-observer-async-workbench', 'DELAYED", "'studio-current-paint-trace', 'DELAYED")
setup = 'const {createPaintInvalidationTrace}=await import('+json.dumps(helper.as_uri())+');\n'
setup += """const paintPort=win.webContents.debugger;
const boundedPaintPort={on:(...args)=>paintPort.on(...args),off:(...args)=>paintPort.off(...args),
 async sendCommand(method,params={}){let timer;try{return await Promise.race([paintPort.sendCommand(method,params),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('PAINT_COMMAND_TIMEOUT:'+method)),20000);})]);}finally{clearTimeout(timer);}}};
const paintTrace=createPaintInvalidationTrace(out,boundedPaintPort);
"""
injections = [
    ('for(let cycle=0;cycle<3;cycle++){', setup+'for(let cycle=0;cycle<3;cycle++){'),
    ('for(let frame=0;frame<120;frame++){', 'for(let frame=0;frame<120;frame++){if(frame===20||frame===80)await paintTrace.start(cycle,frame);'),
    ("if(frame%30===29)await write(", "if(frame===31||frame===91)await paintTrace.stop();if(frame%30===29)await write(")
]
extra = ''.join('change('+json.dumps(a)+','+json.dumps(b)+');\n' for a,b in injections)
change('assert.deepEqual(observerAssertions(source), observerAssertions(original));', extra+'assert.deepEqual(observerAssertions(source), observerAssertions(original));')
change("    const cycles = read(join(out, 'cycles.json'));", """    const traces=read(join(out,'paint-traces.json'));assert.equal(traces.rows.length,6);
    for(const row of traces.rows){assert.equal(row.status,'SEALED');assert(row.bytes>0&&row.bytes<=32*1024*1024);const events=read(join(out,row.stem+'-trace.json')).traceEvents;assert(events.some(e=>e.name==='Paint'));}
    const cycles = read(join(out, 'cycles.json'));""")
change('originalAssertions: transformed.originalAssertions, ioRecords:', 'traces, originalAssertions: transformed.originalAssertions, ioRecords:')
inputs = [Path(__file__).resolve(), base, helper, out/'method.json', ROOT/'docs/development/contracts/N08-STUDIO-CURRENT-PAINT-TRACE.json', ROOT/'docs/development/contracts/N08-STUDIO-PAINT-INVALIDATION.json']
change('const inputs = [process.argv[1],', 'const inputs = ['+','.join(json.dumps(str(p)) for p in inputs)+',process.argv[1],')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'driver.mjs'; entry.write_text(source, encoding='utf8')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='current-paint-trace-specialization/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), edits=edits, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.Popen(['node', str(entry), *sys.argv[1:]], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w', encoding='utf8') as log:
    for line in run.stdout:
        log.write(line); log.flush(); print(line, end='', flush=True)
code=run.wait();(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN')),encoding='utf8')
sys.exit(code)
