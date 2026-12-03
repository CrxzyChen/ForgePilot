"""Collect the missing cumulative allocation view, retaining the old live view."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'scripts/engine-product/diagnose-native-control-isolates.py'
contract=ROOT/'docs/development/contracts/N08-NATIVE-CONTROL-ALLOCATION-TRAFFIC.json'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
out=Path(tempfile.mkdtemp(prefix='native-control-traffic-method-',dir=ROOT/'artifacts/engine-product/N08'))
source=original=base.read_text(encoding='utf8'); edits=[]
def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))
change('ROOT=Path(__file__).resolve().parents[2]','ROOT=Path('+repr(str(ROOT))+')')
change("'docs/development/contracts/N08-NATIVE-CONTROL-ATTRIBUTION.json'",repr(contract.relative_to(ROOT).as_posix()))
change("prefix='native-control-attribution-'","prefix='native-control-traffic-'")
change('includeObjectsCollectedByMajorGC:false,includeObjectsCollectedByMinorGC:false','includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true')
change('files=[Path(__file__).resolve(),','files=[Path('+repr(str(Path(__file__).resolve()))+'),Path('+repr(str(base))+'),Path(__file__).resolve(),')
reverse=source
for e in reversed(edits):
    assert reverse.count(e['after'])==1
    reverse=reverse.replace(e['after'],e['before'])
assert reverse==original
driver=out/'driver.py';driver.write_text(source,encoding='utf8',newline='\n');compile(source,str(driver),'exec')
(out/'method.json').write_text(json.dumps(dict(identity='native-control-traffic-method/1',original=str(base),originalSha256=sha(base),generated=str(driver),generatedSha256=sha(driver),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
print(json.dumps(dict(method=str(out/'method.json'),status='PREPARED_NOT_QUALIFIED')),flush=True)
run=subprocess.Popen([sys.executable,'-X','utf8',str(driver)],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout:log.write(line);log.flush();print(line,end='',flush=True)
code=run.wait();(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN'),indent=2),encoding='utf8');sys.exit(code)
