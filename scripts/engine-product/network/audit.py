"""Preserve pre-N13 test identities/assertions/ignores and audit retired ownership."""
from pathlib import Path
import json,sys,zipfile
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,host_sources,sha,write_new
out=ROOT/'artifacts/engine-product/N13'/('network-audit-'+sys.argv[1]);out.mkdir()
base=ROOT/'artifacts/engine-product/N13/network-before-01'
before=json.loads((base/'native.json').read_bytes());host_before=json.loads((base/'host.json').read_bytes());native=native_sources();host=host_sources()
assert not set(before)-set(native),'No old production owner is replaced by the new network opt-in'
parser=ROOT/'scripts/r10/architecture-rust-assertions.py';scope={'__file__':str(parser)}
exec(parser.read_text(encoding='utf8').split('before={};after={};results=[];failures=[]')[0],scope)
rows=[];ts=[]
with zipfile.ZipFile(base/'source.zip') as z:
    for path in before:
        if not path.endswith('.rs'):continue
        old=z.read(path).decode('utf8').replace('\r\n','\n');new=(ROOT/path).read_text(encoding='utf8');functions=scope['functions'](path,new)
        for name,body in scope['functions'](path,old).items():
            assert name in functions,name
            assertions=scope['assertions'](body);assert assertions==scope['assertions'](functions[name]),name
            rows.append(dict(id=name,assertions=len(assertions)))
        assert old.count('#[ignore')==new.count('#[ignore'),path
    for path in host_before:
        if path.endswith('.test.ts'):assert z.read(path)==(ROOT/path).read_bytes(),path;ts.append(path)
retired=json.loads((ROOT/'artifacts/engine-product/N12/vertical-audit-01/result.json').read_bytes())['retiredPathsChecked']
for path in retired:
    p=ROOT/path;assert not p.exists() or p.is_dir() and not any(x.is_file() for x in p.rglob('*')),path
assert not (ROOT/'crates/script-host').exists() and not (ROOT/'studio/runtime').exists()
write_new(out/'result.json',dict(status='PASS',originalRustTests=len(rows),originalAssertions=sum(r['assertions'] for r in rows),originalTestRows=rows,unchangedOriginalTsTests=ts,retiredPathsChecked=retired,removedProduction=[],addedNative=sorted(set(native)-set(before)),changedNative=[p for p in before if before[p]!=native[p]],changedHost=[p for p in host_before if host_before[p]!=host.get(p)],native=native,host=host,originalArchiveSha256=sha(base/'source.zip'),scope='One Networking Server and one Platform byte transport. Studio IPC remains editor transport; no replaced network implementation existed. Original test assertions/ignores and 495 retired paths retained; no test/performance/device acceptance inferred.'))
print('PASS preserved',len(rows),'Rust tests,',sum(r['assertions'] for r in rows),'assertions,',len(ts),'TS test files,',len(retired),'retired paths')
