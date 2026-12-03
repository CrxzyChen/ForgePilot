"""Observe bounded layer paint invalidations in the unchanged ordinary workload."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
base = ROOT/'scripts/engine-product/check-studio-observer-async-workbench.mjs'
source = original = base.read_text(encoding='utf8')
out = Path(tempfile.mkdtemp(prefix='paint-invalidation-method-', dir=ROOT/'artifacts/engine-product/N08'))
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


for module in ['./studio-observer-async-io.mjs', '../engine/evidence.ts', '../engine/lifecycle-record-writes.ts']:
    change("from '"+module+"'", 'from '+json.dumps((base.parent/module).resolve().as_uri()))
change("'studio-observer-async-workbench', 'DELAYED", "'studio-paint-invalidation', 'DELAYED")
setup = """const paintPort=win.webContents.debugger;
const paintEvents=[],paintTrees=[],paintGeometry=[];let paintCycle=-1,paintFrame=-1,paintOverflow=false;
const paintCommand=async(method)=>{let timer;try{return await Promise.race([paintPort.sendCommand(method),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('PAINT_COMMAND_TIMEOUT:'+method)),15000);})]);}finally{clearTimeout(timer);}};
const paintListener=(_event,method,p)=>{
 if(method==='LayerTree.layerPainted'){
  if(paintEvents.length>=12000){paintOverflow=true;return;}
  paintEvents.push({cycle:paintCycle,frame:paintFrame,tree:paintTrees.length-1,at:performance.now(),...p});
 }else if(method==='LayerTree.layerTreeDidChange'){
  if(paintTrees.length>=12000){paintOverflow=true;return;}
  paintTrees.push({cycle:paintCycle,frame:paintFrame,at:performance.now(),layers:(p.layers??[]).filter(l=>l.drawsContent)});
 }
};paintPort.on('message',paintListener);await paintCommand('DOM.enable');
const paintDocument=await paintCommand('DOM.getDocument');await paintCommand('LayerTree.enable');
"""
geometry = """if(frame===0||frame===60){
 paintGeometry.push({cycle,frame,dpi:expectedDpi,geometry:await js("(()=>{const r=e=>{const b=e.getBoundingClientRect();return{x:b.x,y:b.y,width:b.width,height:b.height}};return{dpi:devicePixelRatio,panel:[...document.querySelectorAll('.player-diagnostic-panel')].map(r),viewport:[innerWidth,innerHeight],document:r(document.documentElement)}})()")});
}
"""
finish = """await paintCommand('LayerTree.disable');paintPort.removeListener('message',paintListener);
await write('paint-invalidation',{status:paintOverflow?'OVERFLOW':'COLLECTED',documentBackendNodeId:paintDocument.root.backendNodeId,events:paintEvents,trees:paintTrees,geometry:paintGeometry});
if(paintOverflow)throw Error('PAINT_EVENT_CAPACITY');
"""
injections = [
    ('for(let cycle=0;cycle<3;cycle++){', setup+'for(let cycle=0;cycle<3;cycle++){paintCycle=cycle;paintFrame=-1;'),
    ('for(let frame=0;frame<120;frame++){', 'for(let frame=0;frame<120;frame++){paintFrame=frame;'),
    ('  const state=await read();', geometry+'  const state=await read();'),
    (" await click('.titlebar-run button[title=\"暂停\"]');", " paintFrame=120;await click('.titlebar-run button[title=\"暂停\"]');"),
    ("cases.push({id:'same-real-Workbench-parent-9warmup30measured-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement'", finish+"cases.push({id:'same-real-Workbench-parent-9warmup30measured-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement'")
]
extra = ''.join('change('+json.dumps(a)+','+json.dumps(b)+');\n' for a,b in injections)
change('assert.deepEqual(observerAssertions(source), observerAssertions(original));', extra+'assert.deepEqual(observerAssertions(source), observerAssertions(original));')
change("    const cycles = read(join(out, 'cycles.json'));", """    const paint=read(join(out,'paint-invalidation.json'));
    assert.equal(paint.status,'COLLECTED');assert.equal(paint.geometry.length,6);
    assert(paint.events.length>0&&paint.events.length<=12000);assert(paint.trees.length>0&&paint.trees.length<=12000);
    assert(paint.geometry.every(g=>g.geometry.dpi===g.dpi&&g.geometry.panel.length===1));
    const cycles = read(join(out, 'cycles.json'));""")
change('originalAssertions: transformed.originalAssertions, ioRecords:', 'paintEvents:paint.events.length, layerTrees:paint.trees.length, originalAssertions: transformed.originalAssertions, ioRecords:')
inputs = [Path(__file__).resolve(), base, out/'method.json', ROOT/'docs/development/contracts/N08-STUDIO-LAYER-PAINT-EVENTS.json']
change('const inputs = [process.argv[1],', 'const inputs = ['+','.join(json.dumps(str(p)) for p in inputs)+',process.argv[1],')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'driver.mjs'; entry.write_text(source, encoding='utf8')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='paint-invalidation-specialization/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), edits=edits, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.Popen(['node', str(entry), *sys.argv[1:]], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w', encoding='utf8') as log:
    for line in run.stdout:
        log.write(line); log.flush(); print(line, end='', flush=True)
code=run.wait();(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN')),encoding='utf8')
sys.exit(code)
