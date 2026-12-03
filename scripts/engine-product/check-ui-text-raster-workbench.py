"""Ordinary entry, original assertions and six phase-addressed provider dumps."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
out = Path(tempfile.mkdtemp(prefix='ui-text-raster-workbench-method-', dir=ROOT/'artifacts/engine-product/N08'))
base = ROOT/'scripts/engine-product/check-studio-observer-async-workbench.mjs'
original = source = base.read_text(encoding='utf8')
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


helper_base = ROOT/'artifacts/engine-product/N08/stable-shell-gpu-pairs-method-vwdd94nh/paired-memory.mjs'
helper_preflight = ROOT/'artifacts/engine-functional/N08/stable-shell-gpu-pairs/run-hbMMRV/result.json'
preflight = json.loads(helper_preflight.read_text(encoding='utf8'))
assert preflight['status'] == 'PASS' and len(preflight['cases']) == 2
assert preflight['hashes'][str(helper_base)] == sha(helper_base)
helper_original = helper_base.read_text(encoding='utf8')
assert helper_original.count('[6, 18, 36]') == 2
helper_source = helper_original.replace('[6, 18, 36]', '[0, 1, 2]')
assert helper_source.replace('[0, 1, 2]', '[6, 18, 36]') == helper_original
helper = out/'paired-memory.mjs'
helper.write_text(helper_source, encoding='utf8')
for module in ['./studio-observer-async-io.mjs', '../engine/evidence.ts', '../engine/lifecycle-record-writes.ts']:
    change("from '"+module+"'", 'from '+json.dumps((base.parent/module).resolve().as_uri()))
change("'studio-observer-async-workbench', 'DELAYED", "'ui-text-raster-workbench', 'DELAYED")
actor_edits = [
    ("import {writeFileSync as writeStartup} from 'node:fs';", "import {writeFileSync as writeStartup} from 'node:fs';import {startStudioNativeMemoryAttribution} from "+json.dumps(helper.as_uri())+';'),
    ('async function probe(){if(started)return;started=true;let failure;try{', 'async function probe(){if(started)return;started=true;let failure,attribution;try{'),
    ('for(let cycle=0;cycle<3;cycle++){', 'attribution=startStudioNativeMemoryAttribution(out,win.webContents,()=>app.getAppMetrics());for(let cycle=0;cycle<3;cycle++){'),
    ('const beforeClose=app.getAppMetrics(),closeAt=performance.now();', "const beforeClose=app.getAppMetrics(),closeAt=performance.now();await attribution.boundary(cycle,'before-close');"),
    ("write('cycle-'+cycle,sample);console.log", "write('cycle-'+cycle,sample);await attribution.boundary(cycle,'after-close');console.log"),
    ('win?.destroy();app.exit(failure?1:0);', 'await attribution?.stop();win?.destroy();app.exit(failure?1:0);'),
    ('product canvas readback options unchanged.', 'text-only product canvases request CPU raster; image canvases retain default options.'),
    ('Mixed UI200/audio32 actual complete Workbench lifecycle.', 'Mixed 20-row/24-node UI and audio32 actual complete Workbench lifecycle; historical UI200 label corrected, original workload unchanged.'),
]
query = "(()=>{const nodes=[...document.querySelectorAll('.native-ui2-node')],image=e=>!!e.querySelector('.native-ui2-image'),visible=e=>e.style.display!=='none'&&parseFloat(e.style.width)>0&&parseFloat(e.style.height)>0,canvases=[...document.querySelectorAll('.native-ui2-pixels')],describe=c=>({id:c.parentElement.dataset.uiId,width:c.width,height:c.height,willReadFrequently:c.getContext('2d').getContextAttributes().willReadFrequently});return{dpi:devicePixelRatio,rowCount:nodes.filter(e=>/^row-[0-9]+$/.test(e.dataset.uiId)).length,visibleText:nodes.filter(e=>visible(e)&&!image(e)&&e.getAttribute('aria-label')).map(e=>e.dataset.uiId).sort(),text:canvases.filter(c=>!image(c.parentElement)).map(describe),images:canvases.filter(c=>image(c.parentElement)).map(describe)}})()"
anchor = "const beforeCloseTree=await tree('before-close-'+cycle)"
actor_edits.append((anchor, "await write('text-raster-'+cycle,await js("+json.dumps(query)+"));"+anchor))
extra = '\n'.join('change('+json.dumps(a)+','+json.dumps(b)+');' for a, b in actor_edits)
change('assert.deepEqual(observerAssertions(source), observerAssertions(original));', extra+'\nassert.deepEqual(observerAssertions(source), observerAssertions(original));')
change("    const cycles = read(join(out, 'cycles.json'));", """    const cycles = read(join(out, 'cycles.json'));
    const attribution = read(join(out, 'native-memory-attribution.json'));
    assert.equal(attribution.status,'COLLECTED_DIAGNOSTIC');assert.equal(attribution.forcedGc,false);
    assert.deepEqual(attribution.selected,[0,1,2].flatMap(cycle=>['before-close','after-close'].map(phase=>({cycle,phase}))));
    assert.equal(attribution.rows.length,6);
    for(const [i,row] of attribution.rows.entries()){
      assert.equal(row.status,'SEALED');assert.equal(row.dump.success,true);assert.equal(row.forcedGc,false);
      assert.deepEqual({cycle:row.cycle,phase:row.phase},attribution.selected[i]);
      assert.equal(row.geometry.dpi,cycles[row.cycle].liveTransitionDpi);
    }
    for(const row of cycles){
      const text=read(join(out,'text-raster-'+row.cycle+'.json'));
      assert.equal(text.dpi,row.liveTransitionDpi);assert.equal(text.rowCount,20);
      assert(text.text.length>0);assert.deepEqual(text.text.map(c=>c.id).sort(),text.visibleText);
      assert(text.text.every(c=>c.width>0&&c.height>0&&c.willReadFrequently===true));
      assert(text.images.length>0);assert(text.images.every(c=>c.willReadFrequently===false));
    }""")
change('originalAssertions: transformed.originalAssertions, ioRecords:', 'providerDumps:6, semanticRows:20, originalAssertions: transformed.originalAssertions, ioRecords:')
inputs = [Path(__file__).resolve(), base, helper_base, helper_preflight, helper, out/'method.json', ROOT/'docs/development/contracts/N08-UI-TEXT-RASTER.json']
change('const inputs = [process.argv[1],', 'const inputs = ['+','.join(json.dumps(str(p)) for p in inputs)+',process.argv[1],')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1, edit['before']
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'driver.mjs'
entry.write_text(source, encoding='utf8')
(out/'method.json').write_text(json.dumps(dict(identity='ui-text-raster-workbench-specialization/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), edits=edits,
    helper=dict(original=str(helper_base),originalSha256=sha(helper_base),generated=str(helper),generatedSha256=sha(helper),change='Only selected cycles 6/18/36 -> 0/1/2; provider algorithm and limits unchanged.'),qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.Popen(['node', str(entry), *sys.argv[1:]], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w', encoding='utf8') as log:
    for line in run.stdout:
        log.write(line);log.flush();print(line,end='',flush=True)
code = run.wait()
(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN'),indent=2),encoding='utf8')
sys.exit(code)
