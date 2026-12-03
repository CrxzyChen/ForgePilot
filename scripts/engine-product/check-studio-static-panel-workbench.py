"""Fixed compositor layer parity and reuse in the original ordinary workload."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'scripts/engine-product/check-studio-observer-async-workbench.mjs'
source=original=base.read_text(encoding='utf8');edits=[]
out=Path(tempfile.mkdtemp(prefix='static-panel-workbench-method-',dir=ROOT/'artifacts/engine-product/N08'))
contract_path=ROOT/'docs/development/contracts/N08-STUDIO-STATIC-PANEL-WORKBENCH.json'
contract=json.loads(contract_path.read_text(encoding='utf8'))


def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))


for module in ['./studio-observer-async-io.mjs','../engine/evidence.ts','../engine/lifecycle-record-writes.ts']:
    change("from '"+module+"'",'from '+json.dumps((base.parent/module).resolve().as_uri()))
change("'studio-observer-async-workbench', 'DELAYED","'studio-static-panel-workbench', 'DELAYED")
css=json.dumps(contract['selectedCss'])
setup="""const panelPort=win.webContents.debugger;let panelLayers=[];const panelSamples=[];
const panelListener=(_event,method,p)=>{if(method==='LayerTree.layerTreeDidChange')panelLayers=p.layers??[];};
const panelCommand=async(method,params={})=>{let timer;try{return await Promise.race([panelPort.sendCommand(method,params),new Promise((_,no)=>{timer=setTimeout(()=>no(Error('PANEL_COMMAND_TIMEOUT:'+method)),15000);})]);}finally{clearTimeout(timer);}};
panelPort.on('message',panelListener);await panelCommand('DOM.enable');let panelDoc,panelBackend;
await panelCommand('LayerTree.enable');
const panelStyle=async value=>js('(()=>{let s=document.getElementById("static-panel-experiment");if(!s){s=document.createElement("style");s.id="static-panel-experiment";document.head.appendChild(s);}s.textContent='+JSON.stringify(value)+';})()');
await panelStyle(PANEL_CSS);
""".replace('PANEL_CSS',css)
sample="""if([15,45,75,105].includes(frame)){
 const row={cycle,frame,dpi:expectedDpi,document:panelLayers.filter(l=>l.drawsContent&&l.backendNodeId===panelDoc.root.backendNodeId),panel:panelLayers.filter(l=>l.drawsContent&&l.backendNodeId===panelBackend)};
 if(Buffer.byteLength(JSON.stringify(row))>1024*1024)throw Error('PANEL_METADATA_CAPACITY');panelSamples.push(row);
}
"""
capture="""{
 const geometry=()=>js("[...document.querySelectorAll('.player-diagnostic-panel,.player-diagnostic-panel button,.player-diagnostic-panel select,.player-diagnostic-panel summary')].map(e=>{const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return{tag:e.tagName,text:e.textContent,disabled:e.disabled??null,rect:[r.x,r.y,r.width,r.height],hit:hit===e||e.contains(hit),position:getComputedStyle(e).position}})");
 const full=async()=>{const png=Buffer.from((await panelCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false})).data,'base64');if(png.readUInt32BE(16)!==Math.round(2000*expectedDpi)||png.readUInt32BE(20)!==Math.round(1600*expectedDpi))throw Error('PANEL_CAPTURE_DIMENSIONS');return png;};
 await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 const before=await geometry();await writeBlob(out+'/panel-'+cycle+'-on.png',await full());
 try{
  await panelStyle('');await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const after=await geometry();await writeBlob(out+'/panel-'+cycle+'-off.png',await full());await write('panel-'+cycle+'-geometry',{before,after,dpi:expectedDpi});
 }finally{await panelStyle(PANEL_CSS);}
}
""".replace('PANEL_CSS',css)
finish="""await panelCommand('LayerTree.disable');panelPort.removeListener('message',panelListener);await write('panel-layer-samples',panelSamples);
"""
actor=[
 ('for(let cycle=0;cycle<3;cycle++){',setup+'for(let cycle=0;cycle<3;cycle++){'),
 ('const initial=await read();',"panelDoc=await panelCommand('DOM.getDocument');const panelNode=(await panelCommand('DOM.querySelector',{nodeId:panelDoc.root.nodeId,selector:'.player-diagnostic-panel'})).nodeId;panelBackend=(await panelCommand('DOM.describeNode',{nodeId:panelNode})).node.backendNodeId;const initial=await read();"),
 ("if(frame%30===29)await write(",sample+"if(frame%30===29)await write("),
 ("const beforeCloseTree=await tree('before-close-'+cycle)",capture+"const beforeCloseTree=await tree('before-close-'+cycle)"),
 ("cases.push({id:'same-real-Workbench-parent-9warmup30measured-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement'",finish+"cases.push({id:'same-real-Workbench-parent-9warmup30measured-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement'")
]
extra=''.join('change('+json.dumps(a)+','+json.dumps(b)+');\n' for a,b in actor)
change('assert.deepEqual(observerAssertions(source), observerAssertions(original));',extra+'assert.deepEqual(observerAssertions(source), observerAssertions(original));')
change("    const cycles = read(join(out, 'cycles.json'));","""    const cycles = read(join(out, 'cycles.json'));
    const samples=read(join(out,'panel-layer-samples.json'));assert.equal(samples.length,12);
    for(let i=0;i<samples.length;i+=2){
      const a=samples[i],b=samples[i+1];assert.equal(a.cycle,b.cycle);assert.equal(a.dpi,b.dpi);
      assert.equal(a.panel.length,1);assert.equal(b.panel.length,1);assert.equal(a.document.length,1);assert.equal(b.document.length,1);
      assert.equal(a.panel[0].layerId,b.panel[0].layerId);assert.equal(a.panel[0].paintCount,b.panel[0].paintCount);
      assert(b.document[0].paintCount>a.document[0].paintCount);
    }
    for(const row of cycles){const g=read(join(out,'panel-'+row.cycle+'-geometry.json'));assert.equal(g.dpi,row.liveTransitionDpi);assert(g.before.length>10);assert.deepEqual(g.before,g.after);}
    const panelPixels=spawnSync('python',['-X','utf8','-c',
      "import json,sys;from pathlib import Path;from PIL import Image;root=Path(sys.argv[1]);rows=[]\\nfor cycle,dpi in enumerate([1.5,2,1]):\\n with Image.open(root/f'panel-{cycle}-on.png') as a,Image.open(root/f'panel-{cycle}-off.png') as b: assert a.size==b.size==(round(2000*dpi),round(1600*dpi)) and a.convert('RGBA').tobytes()==b.convert('RGBA').tobytes(),f'panel pixels cycle {cycle}'\\n rows.append(dict(cycle=cycle,dpi=dpi))\\nprint(json.dumps(dict(status='PASS',rows=rows)))",out],{encoding:'utf8',windowsHide:true});
    writeFileSync(join(out,'panel-pixels.json'),JSON.stringify({exit:panelPixels.status,stdout:panelPixels.stdout,stderr:panelPixels.stderr}));assert.equal(panelPixels.status,0,panelPixels.stderr);""")
change('originalAssertions: transformed.originalAssertions, ioRecords:','fullWindowPairs:3, layerSamples:12, originalAssertions: transformed.originalAssertions, ioRecords:')
inputs=[Path(__file__).resolve(),base,out/'method.json',contract_path,ROOT/contract['neutral']]
change('const inputs = [process.argv[1],','const inputs = ['+','.join(json.dumps(str(p)) for p in inputs)+',process.argv[1],')
reverse=source
for edit in reversed(edits):
    assert reverse.count(edit['after'])==1
    reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'driver.mjs';entry.write_text(source,encoding='utf8')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='static-panel-workbench/1',original=str(base),originalSha256=sha(base),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.Popen(['node',str(entry),*sys.argv[1:]],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout:log.write(line);log.flush();print(line,end='',flush=True)
code=run.wait();(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN')),encoding='utf8');sys.exit(code)
