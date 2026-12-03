"""Unchanged numeric method for the integrated metric-card flow correction."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
base = ROOT/'scripts/engine-product/qualify-ui-stable-shell-studio.py'
source = original = base.read_text(encoding='utf8')
out = Path(tempfile.mkdtemp(prefix='studio-metric-flow-matrix-method-', dir=ROOT/'artifacts/engine-product/N08'))
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


change('\nROOT=Path(__file__).resolve().parents[2]\n', '\nROOT=Path('+repr(str(ROOT))+')\n')
change('N08-UI-STABLE-SHELL-QUALIFICATION.json', 'N08-STUDIO-METRIC-FLOW-QUALIFICATION.json')
change("len(prior['windows'])==1", "len(prior['windows'])==2")
change("prior['windows'][0]['numeric']['status']", "prior['windows'][1]['numeric']['status']")
change("prefix='ui-stable-shell-matrix-method-'", "prefix='studio-metric-flow-numeric-driver-'")
change("extra=[Path(__file__).resolve(),base,", "extra=[Path("+repr(str(Path(__file__).resolve()))+"),Path("+repr(str(base))+"),Path("+repr(str(out/'method.json'))+"),Path(__file__).resolve(),base,")
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'driver.py'
entry.write_text(source, encoding='utf8')
compile(source, str(entry), 'exec')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='studio-metric-flow-matrix-specialization/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), edits=edits, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.Popen([sys.executable, '-X', 'utf8', str(entry), *sys.argv[1:]], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w', encoding='utf8') as log:
    for line in run.stdout:
        log.write(line); log.flush(); print(line, end='', flush=True)
code = run.wait()
(out/'process.json').write_text(json.dumps(dict(exit=code, qualification='NOT_RUN'), indent=2), encoding='utf8')
sys.exit(code)
