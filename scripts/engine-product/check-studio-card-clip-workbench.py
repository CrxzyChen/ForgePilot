"""Original delayed-writer ordinary-entry gate plus read-only card observation."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
base = ROOT/'scripts/engine-product/check-studio-observer-async-workbench.mjs'
source = original = base.read_text(encoding='utf8')
out = Path(tempfile.mkdtemp(prefix='card-clip-workbench-method-', dir=ROOT/'artifacts/engine-product/N08'))
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


for module in ['./studio-observer-async-io.mjs', '../engine/evidence.ts', '../engine/lifecycle-record-writes.ts']:
    change("from '"+module+"'", 'from '+json.dumps((base.parent/module).resolve().as_uri()))
change("'studio-observer-async-workbench', 'DELAYED", "'studio-card-clip-workbench', 'DELAYED")
query = "({dpi:devicePixelRatio,cards:[...document.querySelectorAll('.runtime-summary-grid article')].map(e=>{const s=getComputedStyle(e);return{radius:s.borderRadius,contain:s.contain,background:s.backgroundColor,borderWidth:s.borderWidth,borderStyle:s.borderStyle}})})"
before = "const beforeCloseTree=await tree('before-close-'+cycle)"
after = "await write('card-clip-'+cycle,await js("+json.dumps(query)+"));"+before
change('assert.deepEqual(observerAssertions(source), observerAssertions(original));', 'change('+json.dumps(before)+','+json.dumps(after)+');\nassert.deepEqual(observerAssertions(source), observerAssertions(original));')
change("    const cycles = read(join(out, 'cycles.json'));", """    const cycles = read(join(out, 'cycles.json'));
    for (const row of cycles) {
      const observed = read(join(out, 'card-clip-' + row.cycle + '.json'));
      assert.equal(observed.dpi, row.liveTransitionDpi); assert.equal(observed.cards.length, 4);
      for (const card of observed.cards) assert.deepEqual(card, { radius: '0px', contain: 'layout paint', background: 'rgba(0, 0, 0, 0)', borderWidth: '0px', borderStyle: 'none' });
    }""")
extra = [Path(__file__).resolve(), base, out/'method.json', ROOT/'docs/development/contracts/N08-STUDIO-CARD-CLIP-INTEGRATION.json']
change('const inputs = [process.argv[1],', 'const inputs = ['+','.join(json.dumps(str(p)) for p in extra)+',process.argv[1],')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'driver.mjs'
entry.write_text(source, encoding='utf8')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='card-clip-workbench-specialization/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), edits=edits, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.Popen(['node', str(entry), *sys.argv[1:]], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w', encoding='utf8') as log:
    for line in run.stdout:
        log.write(line); log.flush(); print(line, end='', flush=True)
code = run.wait()
(out/'process.json').write_text(json.dumps(dict(exit=code, qualification='NOT_RUN'), indent=2), encoding='utf8')
sys.exit(code)
