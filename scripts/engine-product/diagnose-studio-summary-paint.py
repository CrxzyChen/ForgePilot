"""One frozen CSS containment experiment atop the unchanged paint observer."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
original_path=ROOT/'scripts/engine-product/diagnose-studio-paint-invalidation.py'
source=original=original_path.read_text(encoding='utf8');edits=[]
out=Path(tempfile.mkdtemp(prefix='summary-paint-method-',dir=ROOT/'artifacts/engine-product/N08'))
def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))
change(chr(10)+'ROOT = Path(__file__).resolve().parents[2]'+chr(10),chr(10)+'ROOT = Path('+repr(str(ROOT))+')'+chr(10))
change("prefix='paint-trace-method-'","prefix='summary-paint-driver-'")
change('"prefix=\'paint-trace-\'"','"prefix=\'summary-paint-\'"')
change("'studio-paint-invalidation', 'SHORT_PAINT_DIAGNOSTIC_NOT_QUALIFICATION'","'studio-summary-paint', 'SELECTED_CSS_DIAGNOSTIC_NOT_QUALIFICATION'")
injection=r'''
summary_contract=ROOT/'docs/development/contracts/N08-STUDIO-SUMMARY-PAINT.json'
summary_css=read(summary_contract)['selectedCss']
worker_change('for(let cycle=0;cycle<3;cycle++){', 'await js('+json.dumps("(()=>{const s=document.createElement('style');s.id='summary-paint-experiment';s.textContent="+json.dumps(summary_css)+";document.head.appendChild(s);})()")+');for(let cycle=0;cycle<3;cycle++){')
comparison="""
 const summaryGeometry=()=>js("[...document.querySelectorAll('.runtime-summary-grid article,.runtime-summary-grid article>*')].map(e=>{const r=e.getBoundingClientRect();return{tag:e.tagName,text:e.textContent,rect:[r.x,r.y,r.width,r.height]}})");
 const fullCapture=async()=>Buffer.from((await win.webContents.debugger.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false})).data,'base64');
 await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 const summaryBefore=await summaryGeometry(),summaryOn=await fullCapture();
 await js("document.getElementById('summary-paint-experiment').textContent='';void 0");
 await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 const summaryAfter=await summaryGeometry(),summaryOff=await fullCapture();
 writeFileSync(out+'/summary-'+cycle+'-on.png',summaryOn);writeFileSync(out+'/summary-'+cycle+'-off.png',summaryOff);
 write('summary-'+cycle+'-geometry',{before:summaryBefore,after:summaryAfter,dpi:expectedDpi});
 assert.deepEqual(summaryAfter,summaryBefore,'Summary containment geometry');
 assert.deepEqual(await nativeImage.createFromBuffer(summaryOn).toBitmap(),await nativeImage.createFromBuffer(summaryOff).toBitmap(),'Summary containment pixels');
 await js("document.getElementById('summary-paint-experiment').textContent="+JSON.stringify(SUMMARY_CSS)+";void 0");
""".replace('SUMMARY_CSS',json.dumps(summary_css))
worker_change("if(cycle<3){",comparison+"if(cycle<3){")
method['hashes'][str(summary_contract)]=sha(summary_contract)
'''
change('for original_text,changed,changes in [(client_original,client_source,client_edits),(worker_original,worker_source,worker_edits)]:',injection+'\nfor original_text,changed,changes in [(client_original,client_source,client_edits),(worker_original,worker_source,worker_edits)]:')
change("[Path(__file__).resolve(),original_path,out/'method.json']","[Path("+repr(str(Path(__file__).resolve()))+"),Path("+repr(str(original_path))+"),Path("+repr(str(out/'method.json'))+"),Path(__file__).resolve(),original_path,out/'method.json']")
reverse=source
for e in reversed(edits):
    assert reverse.count(e['after'])==1
    reverse=reverse.replace(e['after'],e['before'])
assert reverse==original
entry=out/'driver.py';entry.write_text(source,encoding='utf8');compile(source,str(entry),'exec')
(out/'method.json').write_text(json.dumps(dict(original=str(original_path),originalSha256=sha(original_path),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.run([sys.executable,'-X','utf8',str(entry),*sys.argv[1:]],cwd=ROOT,capture_output=True,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode,stdout=run.stdout,stderr=run.stderr),indent=2),encoding='utf8')
print(run.stdout);print(run.stderr,file=sys.stderr);print(json.dumps(dict(method=str(out/'method.json'),exit=run.returncode)))
sys.exit(run.returncode)
