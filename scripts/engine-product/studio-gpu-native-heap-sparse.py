"""Versioned diagnostic-only interval change with reversible source specialization."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
phase=sys.argv[1]
names={'preflight':'check-studio-gpu-native-heap.py','collect':'diagnose-studio-gpu-native-heap.py','analyze':'analyze-studio-gpu-native-heap.py'}
assert phase in names
original_path=ROOT/'scripts/engine-product'/names[phase]
source=original=original_path.read_text(encoding='utf8');edits=[]
out=Path(tempfile.mkdtemp(prefix='gpu-native-heap-sparse-'+phase+'-method-',dir=ROOT/'artifacts/engine-product/N08'))

def change(before,after,count=1):
    global source
    assert source.count(before)==count,(before,source.count(before),count)
    source=source.replace(before,after);edits.append(dict(before=before,after=after,count=count))

change('ROOT = Path(__file__).resolve().parents[2]' if phase=='preflight' else 'ROOT=Path(__file__).resolve().parents[2]','ROOT=Path('+repr(str(ROOT))+')')
if phase!='analyze':
    change('N08-GPU-NATIVE-HEAP-ATTRIBUTION.json','N08-GPU-NATIVE-HEAP-SPARSE.json')
    change("[Path(__file__).resolve(),original_path,out/'method.json']",'['+','.join('Path('+repr(str(p))+')' for p in [Path(__file__).resolve(),original_path,out/'method.json'])+",Path(__file__).resolve(),original_path,out/'method.json']")
if phase=='preflight':
    change('samplingRate:65536','samplingRate:262144',2)
    change("prefix='gpu-native-heap-preflight-method-'","prefix='gpu-native-heap-sparse-preflight-method-'")
    change('studio-gpu-native-heap-preflight-','studio-gpu-native-heap-sparse-preflight-')
    change("'studio-gpu-native-heap', 'GPU_HEAP","'studio-gpu-native-heap-sparse', 'GPU_HEAP")
elif phase=='collect':
    change("prefix='gpu-native-heap-method-'","prefix='gpu-native-heap-sparse-method-'")
    change("resolve('artifacts/engine-product/N08/studio-gpu-native-heap-')","resolve('artifacts/engine-product/N08/studio-gpu-native-heap-sparse-')")
else:
    change('samplingRate=65536','samplingRate=262144')
    change('for p in [Path(__file__).resolve(),receipt_path,cycles_path,archive]:','for p in ['+','.join('Path('+repr(str(p))+')' for p in [Path(__file__).resolve(),original_path,out/'method.json'])+',Path(__file__).resolve(),receipt_path,cycles_path,archive]:')
reverse=source
for edit in reversed(edits):
    assert reverse.count(edit['after'])==edit['count']
    reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'driver.py';entry.write_text(source,encoding='utf8',newline='\n');compile(source,str(entry),'exec')
(out/'method.json').write_text(json.dumps(dict(identity='gpu-native-heap-sparse-specialization/1',phase=phase,original=str(original_path),originalSha256=sha(original_path),generated=str(entry),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.Popen([sys.executable,'-X','utf8',str(entry),*sys.argv[2:]],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout:log.write(line);log.flush();print(line,end='',flush=True)
code=run.wait();(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN'),indent=2),encoding='utf8');sys.exit(code)
