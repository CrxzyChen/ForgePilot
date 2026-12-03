"""Original ordinary entry plus current layout and bounded reference captures."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'scripts/engine-product/check-studio-observer-async-workbench.mjs'
original=source=base.read_text(encoding='utf8')
out=Path(tempfile.mkdtemp(prefix='metric-flow-workbench-method-',dir=ROOT/'artifacts/engine-product/N08'))
edits=[]


def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))


for module in ['./studio-observer-async-io.mjs','../engine/evidence.ts','../engine/lifecycle-record-writes.ts']:
    change("from '"+module+"'",'from '+json.dumps((base.parent/module).resolve().as_uri()))
change("'studio-observer-async-workbench', 'DELAYED","'studio-metric-flow-workbench', 'DELAYED")
capture="""{
 const geometry=()=>js("[...document.querySelectorAll('.runtime-summary-grid article,.runtime-summary-grid small,.runtime-summary-grid strong,.runtime-summary-grid code')].map(e=>{const r=e.getBoundingClientRect();return{tag:e.tagName,text:e.textContent,rect:[r.x,r.y,r.width,r.height]}})");
 const computed=()=>js("[...document.querySelectorAll('.runtime-summary-grid article')].map(e=>{const s=getComputedStyle(e),box=e.querySelector('.runtime-summary-content'),b=getComputedStyle(box);return{display:s.display,contain:s.contain,radius:s.borderRadius,contentDisplay:b.display,direction:b.flexDirection,gap:b.gap,minWidth:b.minWidth,height:b.height,children:box.children.length}})");
 const full=async()=>Buffer.from((await win.webContents.debugger.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false})).data,'base64');
 await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 const before=await geometry();await write('metric-flow-'+cycle,await computed());await writeBlob(out+'/summary-'+cycle+'-on.png',await full());
 try{
  await js("(()=>{const s=document.createElement('style');s.id='metric-flow-reference';s.textContent='.runtime-summary-grid article{display:grid}.runtime-summary-content{display:contents}';document.head.appendChild(s);})()");
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const after=await geometry();await writeBlob(out+'/summary-'+cycle+'-off.png',await full());await write('summary-'+cycle+'-geometry',{before,after,dpi:expectedDpi});
 }finally{await js("document.getElementById('metric-flow-reference')?.remove();void 0");}
}
"""
anchor="const beforeCloseTree=await tree('before-close-'+cycle)"
extra='change('+json.dumps(anchor)+','+json.dumps(capture+anchor)+');\n'
for a,b in [
    ('Mixed UI200/audio32 actual complete Workbench lifecycle.','Mixed 20-row/24-node UI and audio32 actual complete Workbench lifecycle; original workload unchanged.'),
    ('product canvas readback options unchanged.','only glyph scratch requests CPU raster; HTML leaf canvas options are unchanged.'),
]:extra+='change('+json.dumps(a)+','+json.dumps(b)+');\n'
change('assert.deepEqual(observerAssertions(source), observerAssertions(original));',extra+'assert.deepEqual(observerAssertions(source), observerAssertions(original));')
change("    const cycles = read(join(out, 'cycles.json'));","""    const cycles = read(join(out, 'cycles.json'));
    for(const row of cycles){
      const cards=read(join(out,'metric-flow-'+row.cycle+'.json'));assert.equal(cards.length,4);
      assert(cards.every(c=>c.display==='block'&&c.contain==='layout paint'&&c.radius==='0px'&&c.contentDisplay==='flex'&&c.direction==='column'&&c.gap==='7px'&&c.minWidth==='min-content'&&c.children===2));
      const geometry=read(join(out,'summary-'+row.cycle+'-geometry.json'));
      assert.equal(geometry.dpi,row.liveTransitionDpi);assert.equal(geometry.before.length,12);assert.deepEqual(geometry.before,geometry.after);
    }""")
change('originalAssertions: transformed.originalAssertions, ioRecords:','fullWindowReferencePairs:3, originalAssertions: transformed.originalAssertions, ioRecords:')
extra_inputs=[Path(__file__).resolve(),base,out/'method.json',ROOT/'docs/development/contracts/N08-STUDIO-METRIC-FLOW.json',ROOT/'docs/development/contracts/N08-STUDIO-METRIC-FLOW-WORK.json']
change('const inputs = [process.argv[1],','const inputs = ['+','.join(json.dumps(str(p)) for p in extra_inputs)+',process.argv[1],')
reverse=source
for e in reversed(edits):
    assert reverse.count(e['after'])==1,e['before']
    reverse=reverse.replace(e['after'],e['before'])
assert reverse==original
entry=out/'driver.mjs';entry.write_text(source,encoding='utf8')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='metric-flow-workbench-specialization/1',original=str(base),originalSha256=sha(base),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.Popen(['node',str(entry),*sys.argv[1:]],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout:log.write(line);log.flush();print(line,end='',flush=True)
code=run.wait();(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN')),encoding='utf8');sys.exit(code)
