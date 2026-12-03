"""Preserve the unchanged, unused Player companion's original source bindings."""
from pathlib import Path
import hashlib,json,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
source=base/'session-schedule-player-companion-tjyajf94/result.json';receipt=read(source)
contract=root/'docs/development/contracts/N08-NATIVE-RUN-LOOP-WAIT.json'
aliases={str(Path(s['source']).resolve()):s for s in read(contract)['snapshots']}
bindings={};substitutions=[]
for path,h in receipt['hashes'].items():
    p=Path(path).resolve()
    if sha(p)!=h:
        row=aliases[str(p)];assert row['sha256']==h and sha(row['snapshot'])==h
        bindings[row['snapshot']]=h;substitutions.append(dict(original=path,**row))
    else:bindings[path]=h
assert len(substitutions)==2
for p,h in receipt['binaries'].items():assert sha(p)==h
for p in [source,contract,Path(__file__).resolve()]:bindings[str(p)]=sha(p)
receipt['hashes']=bindings;receipt['historicalSourceBindings']=substitutions
receipt['scope']='Unchanged historical Player companion copied by the Studio builder; not used by Studio simulation and not current Player qualification.'
out=Path(tempfile.mkdtemp(prefix='run-loop-player-companion-',dir=base))/'result.json'
out.write_text(json.dumps(receipt,indent=2),encoding='utf-8');print(json.dumps(dict(result=str(out))))
