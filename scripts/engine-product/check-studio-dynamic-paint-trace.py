"""Attribute the remaining paint of a rejected CSS experiment without adopting it."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
base = ROOT/'scripts/engine-product/check-studio-current-paint-trace.py'
contract_path = ROOT/'docs/development/contracts/N08-STUDIO-DYNAMIC-PAINT-TRACE.json'
contract = json.loads(contract_path.read_text(encoding='utf8'))
experiment_path = ROOT/contract['experiment']
experiment = json.loads(experiment_path.read_text(encoding='utf8'))
assert json.loads((ROOT/contract['failedGate']).read_text(encoding='utf8'))['status'] == 'FAIL'
assert json.loads((ROOT/contract['pixelAnalysis']).read_text(encoding='utf8'))['status'] == 'PIXEL_OR_GEOMETRY_MISMATCH'
assert Path(sys.argv[1]).resolve() == (ROOT/contract['candidate']).resolve()
source = original = base.read_text(encoding='utf8')
out = Path(tempfile.mkdtemp(prefix='dynamic-paint-trace-method-', dir=ROOT/'artifacts/engine-product/N08'))
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


change('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path('+repr(str(ROOT))+')')
change("prefix='current-paint-trace-method-'", "prefix='dynamic-paint-trace-inner-'")
change("\"'studio-current-paint-trace', 'DELAYED\"", "\"'studio-dynamic-paint-trace', 'DELAYED\"")
change('N08-STUDIO-CURRENT-PAINT-TRACE.json', 'N08-STUDIO-DYNAMIC-PAINT-TRACE.json')
css_setup = 'await win.webContents.insertCSS('+json.dumps(experiment['selectedCss'])+');\n'
change('injections = [', 'setup += '+repr(css_setup)+'\ninjections = [')
bound = [Path(__file__).resolve(), base, experiment_path, ROOT/contract['failedGate'], ROOT/contract['pixelAnalysis'], out/'method.json']
change('inputs = [Path(__file__).resolve(),', 'inputs = ['+','.join('Path('+repr(str(p))+')' for p in bound)+',Path(__file__).resolve(),')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'driver.py'
entry.write_text(source, encoding='utf8')
compile(source, str(entry), 'exec')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='dynamic-paint-trace-specialization/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), edits=edits, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.Popen([sys.executable, '-X', 'utf8', str(entry), *sys.argv[1:]], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w', encoding='utf8') as log:
    for line in run.stdout:
        log.write(line)
        log.flush()
        print(line, end='', flush=True)
code = run.wait()
(out/'process.json').write_text(json.dumps(dict(exit=code, qualification='NOT_RUN')), encoding='utf8')
sys.exit(code)
