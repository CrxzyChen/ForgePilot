"""One unchanged matrix for the integrated compositor capacity correction."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
contract_path = ROOT/'docs/development/contracts/N08-COMPOSITOR-STUDIO-QUALIFICATION.json'
contract = read(contract_path)
assert len(sys.argv) == 8
assert Path(sys.argv[1]).resolve() == ROOT/contract['candidate']
integration_path = ROOT/contract['integration']; integration = read(integration_path)
assert integration['status'] == 'INTEGRATED_STUDIO_NUMERIC_PENDING'
assert integration['controlEvidenceReused'] and not integration['newControlCapture']
for p,h in integration['hashes'].items(): assert sha(p) == h,p
prior_path = ROOT/contract['priorFailure']; prior = read(prior_path)
assert prior['status'] == 'INCOMPLETE_OR_FAILED' and len(prior['windows']) == 2
base = ROOT/'scripts/engine-product/measure-studio-async-memory.py'
out = Path(tempfile.mkdtemp(prefix='compositor-studio-matrix-method-',dir=ROOT/'artifacts/engine-product/N08'))
source = original = base.read_text(encoding='utf8'); edits = []

def change(before,after):
    global source
    assert source.count(before) == 1,before
    source = source.replace(before,after); edits.append(dict(before=before,after=after))

change('ROOT=Path(__file__).resolve().parents[2]', 'ROOT=Path('+repr(str(ROOT))+')')
change("prefix='studio-async-memory-method-'", "prefix='studio-compositor-memory-method-'")
extra = [Path(__file__).resolve(),base,contract_path,integration_path,prior_path]
change('extra.update({str(p):sha(p) for p in [Path(__file__).resolve(),', 'extra.update({str(p):sha(p) for p in ['+','.join('Path('+repr(str(p))+')' for p in extra)+',Path(__file__).resolve(),')
reverse = source
for e in reversed(edits):
    assert reverse.count(e['after']) == 1
    reverse = reverse.replace(e['after'],e['before'])
assert reverse == original
driver = out/'driver.py'; driver.write_text(source,encoding='utf8',newline='\n'); compile(source,str(driver),'exec')
(out/'method.json').write_text(json.dumps(dict(identity='compositor-studio-matrix-method/1',original=str(base),originalSha256=sha(base),generated=str(driver),generatedSha256=sha(driver),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
print(json.dumps(dict(method=str(out/'method.json'),status='PREPARED_NOT_QUALIFIED')),flush=True)
run = subprocess.Popen([sys.executable,'-X','utf8',str(driver),*sys.argv[1:]],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout: log.write(line); log.flush(); print(line,end='',flush=True)
code = run.wait()
(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN'),indent=2),encoding='utf8')
sys.exit(code)
