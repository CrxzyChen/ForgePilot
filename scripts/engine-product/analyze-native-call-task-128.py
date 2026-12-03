"""Run exact original analyses with explicit128-frame admission, not forged256 data."""
from pathlib import Path
import hashlib,json,runpy,sys,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
out=Path(tempfile.mkdtemp(prefix='native-call-task128-analysis-',dir=base));rows=[]
def derive(name,replacements):
    p=root/'scripts/engine-product'/name;code=p.read_text(encoding='utf-8')
    for a,b in replacements:
        assert a in code,a
        code=code.replace(a,b)
    generated=out/name;generated.write_text(code,encoding='utf-8')
    rows.append(dict(source=str(p),sourceSha256=hashlib.sha256(p.read_bytes()).hexdigest(),changes=replacements,generated=str(generated),generatedSha256=hashlib.sha256(generated.read_bytes()).hexdigest()))
    return generated
parent=derive('analyze-cadence-window-v2.py',[
    ('==256','==128'),('EXACT256RAF','EXACT128RAF')])
calls=derive('analyze-native-call-task-attribution.py',[
    ("Path('scripts/engine-product/analyze-cadence-window-v2.py').resolve()",f'Path({str(parent)!r})'),
    ('==256','==128'),('N08-NATIVE-CALL-TASK-ATTRIBUTION.json','N08-NATIVE-CALL-TASK-128.json')])
cache=derive('analyze-native-cache-task-scopes.py',[
    ("Path('scripts/engine-product/analyze-native-call-task-attribution.py').resolve()",f'Path({str(calls)!r})'),
    ('N08-NATIVE-CACHE-TASK-SCOPES.json','N08-NATIVE-CALL-TASK-128.json')])
(out/'derivation.json').write_text(json.dumps(dict(sources=rows,driver=str(Path(__file__).resolve()),driverSha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()),indent=2)+'\n',encoding='utf-8')
original=sys.argv[1];sys.dont_write_bytecode=True
for p in [calls,cache]:
    sys.argv=[str(p),original];runpy.run_path(str(p),run_name='__main__')
print(json.dumps(dict(derivation=str(out/'derivation.json'))))
