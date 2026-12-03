"""Keep the unused Player companion bound to its original archived source."""
from pathlib import Path
import json,hashlib,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
source=base/'player-commit-endpoint-build-NpeklQ/result.json';old=read(source)
progress=Path(read(base/'clock-runtime-final-verification.json')['progress']);r=read(progress)
aliases={a['path']:a for a in r['historicalSourceBindings']}
bindings={};substitutions=[]
for path,h in old['hashes'].items():
    p=Path(path).resolve()
    if sha(p)!=h:
        a=aliases[str(p)];assert a['expectedSha256']==h and sha(a['snapshot'])==h
        bindings[a['snapshot']]=h;substitutions.append(dict(original=path,**a))
    else:bindings[path]=h
assert len(substitutions)==2
for p,h in old['binaries'].items():assert sha(p)==h,p
for p in [source,progress,Path(__file__).resolve(),base/'clock-promoted-window-build.log']:bindings[str(p)]=sha(p)
old['hashes']=bindings;old['historicalSourceBindings']=substitutions
old['scope']='Historical unchanged Player companion copied by ordinary Studio builder, unused by this Studio-only window. Does not assert current runtime source is present in Player or provide Player performance qualification.'
out=Path(tempfile.mkdtemp(prefix='clock-window-player-companion-',dir=base))/'result.json'
out.write_text(json.dumps(old,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(out))))
