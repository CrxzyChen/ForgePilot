"""Bind the existing tested binary to the byte-identical promoted Rust sources."""
from pathlib import Path
import hashlib,json,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
verified=base/'clock-runtime-final-verification.json';v=read(verified)
assert v['status']=='TYPED_CLOCK_PROMOTED'and v['testedRustSourcesEqualCurrent']==544
progress=Path(v['progress']);assert sha(progress)==v['hashes'][str(progress)]
r=read(progress);builtpath=Path(r['build']);built=read(builtpath)
assert sha(builtpath)==r['hashes'][str(builtpath)]
for p,h in r['productionSources'].items():assert sha(p)==h,p
changes={c['path']:c for c in r['changes']}
aliases=[]
for p,h in built['hashes'].items():
    if p in changes:
        c=changes[p];assert h==c['before']and sha(p)==c['after']==sha(c['testedSource'])
        alias=next(a for a in r['historicalSourceBindings']if a['path']==p)
        assert sha(alias['snapshot'])==h
        aliases.append(alias);built['hashes'][p]=c['after']
    else:assert sha(p)==h,p
for p,h in built['binaries'].items():assert sha(p)==h,p
for p in (builtpath.parent/'isolated-root').rglob('*.rs'):
    assert sha(p)==sha(root/p.relative_to(builtpath.parent/'isolated-root')),p
out=Path(tempfile.mkdtemp(prefix='clock-promoted-runtime-',dir=base))
for p in [verified,progress,builtpath,Path(__file__).resolve()]:built['hashes'][str(p)]=sha(p)
for a in aliases:built['hashes'][a['snapshot']]=a['expectedSha256']
built['historicalSourceBindings']=aliases
built['scope']='Existing tested Release binary, all 544 Rust sources identical to promoted ordinary source. No rebuild, installation or active-client replacement. Player companion is not qualified by this receipt.'
(out/'result.json').write_text(json.dumps(built,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(out/'result.json'))))
