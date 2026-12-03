"""Bounded current ordinary-entry paint command inventory; no product mutation."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
base = ROOT/'scripts/engine-product/check-studio-observer-async-workbench.mjs'
original = source = base.read_text(encoding='utf8')
out = Path(tempfile.mkdtemp(prefix='paint-path-workbench-method-', dir=ROOT/'artifacts/engine-product/N08'))
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


for module in ['./studio-observer-async-io.mjs', '../engine/evidence.ts', '../engine/lifecycle-record-writes.ts']:
    change("from '"+module+"'", 'from '+json.dumps((base.parent/module).resolve().as_uri()))
change("'studio-observer-async-workbench', 'DELAYED", "'studio-paint-path-workbench', 'DELAYED")
setup = """let paintLayers=[];
const paintPort=win.webContents.debugger;
const paintCommand=async(method,params={})=>{let timer;try{return await Promise.race([paintPort.sendCommand(method,params),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('PAINT_COMMAND_TIMEOUT:'+method)),15000);})]);}finally{clearTimeout(timer);}};
paintPort.on('message',(_event,method,params)=>{if(method==='LayerTree.layerTreeDidChange')paintLayers=params.layers??[];});
await paintCommand('DOM.enable');await paintCommand('LayerTree.enable');
"""
capture = """{
 await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 const document=await paintCommand('DOM.getDocument');
 const layers=paintLayers.filter(l=>l.drawsContent&&l.backendNodeId===document.root.backendNodeId);
 if(layers.length!==1)throw Error('PAINT_DOCUMENT_LAYER:'+JSON.stringify({root:document.root.backendNodeId,layers:paintLayers}));
 let snapshot;
 try{
  snapshot=await paintCommand('LayerTree.makeSnapshot',{layerId:layers[0].layerId});
  const log=await paintCommand('LayerTree.snapshotCommandLog',{snapshotId:snapshot.snapshotId});
  if(!log.commandLog.length||Buffer.byteLength(JSON.stringify(log))>4*1024*1024)throw Error('PAINT_COMMAND_CAPACITY');
  await write('paint-path-'+cycle+'-commands',log);
  const elements=await js("[...document.querySelectorAll('body *')].map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return{tag:e.tagName,id:e.id,class:e.className,text:e.childElementCount?undefined:e.textContent?.slice(0,120),rect:[r.x,r.y,r.width,r.height],radius:[s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomRightRadius,s.borderBottomLeftRadius],border:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth],background:s.backgroundColor,contain:s.contain,overflow:s.overflow}}).filter(e=>e.rect[2]>0&&e.rect[3]>0)");
  if(Buffer.byteLength(JSON.stringify(elements))>4*1024*1024)throw Error('PAINT_ELEMENT_CAPACITY');
  await write('paint-path-'+cycle+'-elements',elements);
  await write('paint-path-'+cycle+'-layer',{dpi:expectedDpi,layer:layers[0],layers:paintLayers});
 }finally{if(snapshot)await paintCommand('LayerTree.releaseSnapshot',{snapshotId:snapshot.snapshotId});}
 if(cycle===2)await paintCommand('LayerTree.disable');
}
"""
extra = 'change('+json.dumps('for(let cycle=0;cycle<3;cycle++){')+','+json.dumps(setup+'for(let cycle=0;cycle<3;cycle++){')+');\n'
anchor = "const beforeCloseTree=await tree('before-close-'+cycle)"
extra += 'change('+json.dumps(anchor)+','+json.dumps(capture+anchor)+');\n'
change('assert.deepEqual(observerAssertions(source), observerAssertions(original));', extra+'assert.deepEqual(observerAssertions(source), observerAssertions(original));')
change("    const cycles = read(join(out, 'cycles.json'));", """    const cycles = read(join(out, 'cycles.json'));
    for(const row of cycles){
      const commands=read(join(out,'paint-path-'+row.cycle+'-commands.json')).commandLog;
      const elements=read(join(out,'paint-path-'+row.cycle+'-elements.json'));
      assert(commands.some(c=>c.method==='drawPath'));assert(elements.length>0);
      assert.equal(read(join(out,'paint-path-'+row.cycle+'-layer.json')).dpi,row.liveTransitionDpi);
    }""")
change('originalAssertions: transformed.originalAssertions, ioRecords:', 'paintCommandInventories:3, originalAssertions: transformed.originalAssertions, ioRecords:')
inputs = [Path(__file__).resolve(), base, out/'method.json', ROOT/'docs/development/contracts/N08-STUDIO-PAINT-PATH-INVENTORY.json']
change('const inputs = [process.argv[1],', 'const inputs = ['+','.join(json.dumps(str(p)) for p in inputs)+',process.argv[1],')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'driver.mjs'
entry.write_text(source, encoding='utf8')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='paint-path-workbench-specialization/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), edits=edits, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.Popen(['node', str(entry), *sys.argv[1:]], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w', encoding='utf8') as log:
    for line in run.stdout:
        log.write(line); log.flush(); print(line, end='', flush=True)
code = run.wait()
(out/'process.json').write_text(json.dumps(dict(exit=code, qualification='NOT_RUN')), encoding='utf8')
sys.exit(code)
