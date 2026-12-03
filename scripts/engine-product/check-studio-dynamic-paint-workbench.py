"""Specialize the strict ordinary layer observer for three dynamic regions."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'scripts/engine-product/check-studio-static-panel-workbench.py'
source=original=base.read_text(encoding='utf8');edits=[]
out=Path(tempfile.mkdtemp(prefix='dynamic-paint-workbench-method-',dir=ROOT/'artifacts/engine-product/N08'))


def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))


change('ROOT=Path(__file__).resolve().parents[2]','ROOT=Path('+repr(str(ROOT))+')')
change("prefix='static-panel-workbench-method-'","prefix='dynamic-paint-inner-method-'")
change('N08-STUDIO-STATIC-PANEL-WORKBENCH.json','N08-STUDIO-DYNAMIC-PAINT-LAYERS.json')
change("'studio-static-panel-workbench', 'DELAYED","'studio-dynamic-paint-workbench', 'DELAYED")
change('let panelDoc,panelBackend;','let panelDoc,panelBackends;')
change("const panelNode=(await panelCommand('DOM.querySelector',{nodeId:panelDoc.root.nodeId,selector:'.player-diagnostic-panel'})).nodeId;panelBackend=(await panelCommand('DOM.describeNode',{nodeId:panelNode})).node.backendNodeId;",
       "panelBackends={};for(const [name,selector] of Object.entries({summary:'.runtime-summary-grid',status:'.status-bar',game:'.native-game-ui'})){const node=(await panelCommand('DOM.querySelector',{nodeId:panelDoc.root.nodeId,selector})).nodeId;panelBackends[name]=(await panelCommand('DOM.describeNode',{nodeId:node})).node.backendNodeId;}")
change('const row={cycle,frame,dpi:expectedDpi,document:','const row={cycle,frame,dpi:expectedDpi,backends:panelBackends,document:')
change('l.drawsContent&&l.backendNodeId===panelBackend','l.drawsContent&&Object.values(panelBackends).includes(l.backendNodeId)')
change('.player-diagnostic-panel,.player-diagnostic-panel button,.player-diagnostic-panel select,.player-diagnostic-panel summary',
       '.runtime-summary-grid,.runtime-summary-grid article,.runtime-summary-grid small,.runtime-summary-grid strong,.runtime-summary-grid code,.status-bar,.status-bar button,.native-game-ui,.native-ui2-node,.native-ui2-pixels')
change('assert.equal(a.panel.length,1);assert.equal(b.panel.length,1);','assert.equal(a.panel.length,3);assert.equal(b.panel.length,3);')
change('assert.equal(a.panel[0].layerId,b.panel[0].layerId);assert.equal(a.panel[0].paintCount,b.panel[0].paintCount);',
       'for(const name of [\'summary\',\'status\',\'game\']){const x=a.panel.find(l=>l.backendNodeId===a.backends[name]),y=b.panel.find(l=>l.backendNodeId===b.backends[name]);assert(x&&y);assert.equal(x.layerId,y.layerId);assert(y.paintCount>x.paintCount,name);}')
change('assert(b.document[0].paintCount>a.document[0].paintCount);','assert.equal(b.document[0].paintCount,a.document[0].paintCount);')
change("ROOT/contract['neutral']","ROOT/contract['currentPaintTrace']")
change('inputs=[Path(__file__).resolve(),base,','inputs=['+','.join('Path('+repr(str(p))+')' for p in [Path(__file__).resolve(),base,out/'method.json'])+',Path(__file__).resolve(),base,')
reverse=source
for edit in reversed(edits):
    assert reverse.count(edit['after'])==1
    reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'driver.py';entry.write_text(source,encoding='utf8');compile(source,str(entry),'exec')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='dynamic-paint-workbench-specialization/1',original=str(base),originalSha256=sha(base),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.Popen([sys.executable,'-X','utf8',str(entry),*sys.argv[1:]],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout:log.write(line);log.flush();print(line,end='',flush=True)
code=run.wait();(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN')),encoding='utf8');sys.exit(code)
