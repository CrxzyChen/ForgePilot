"""Retain original assertions, test identities and ignores across the API cleanup."""
import argparse,json,zipfile
from pathlib import Path
from sources import ROOT,native_sources,host_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');a=p.parse_args()
base=ROOT/'artifacts/engine-product/N11/api-cleanup-before-01';out=base.parent/('api-cleanup-audit-'+a.attempt);out.mkdir(exist_ok=False)
before=json.loads((base/'native.json').read_bytes());after=native_sources();host=host_sources()
assert host==json.loads((base/'host.json').read_bytes())
old_socket='crates/player/src/animation_socket_resource.rs';new_socket='crates/player/src/test_support/animation_socket_resource.rs'
moves={old_socket:new_socket} if not (ROOT/old_socket).exists() else {}
assert set(before)-set(after)==set(moves)
parser=ROOT/'scripts/r10/architecture-rust-assertions.py';scope={'__file__':str(parser)}
exec(parser.read_text(encoding='utf8').split('before={};after={};results=[];failures=[]')[0],scope)
functions=scope['functions'];assertions=scope['assertions'];rows=[]
with zipfile.ZipFile(base/'source.zip') as z:
 for path in before:
  if not path.endswith('.rs'):continue
  target=moves.get(path,path);old=z.read(path).decode('utf8').replace('\r\n','\n');new=(ROOT/target).read_text(encoding='utf8')
  # Map the physical test fixture path only. Runtime module/test names stay unchanged.
  original=functions(path,old);current=functions(path,new)
  for name,body in original.items():
   assert name in current,name
   assert assertions(body)==assertions(current[name]),name
   rows.append(dict(id=name,assertions=len(assertions(body)),status='UNCHANGED'))
  assert old.count('#[ignore')==new.count('#[ignore'),path
  if path in moves:assert old==new,'Socket fixture must be byte-equivalent after newline normalization'
report=dict(status='PASS_ORIGINAL_ASSERTIONS_AND_IGNORES_PRESERVED',testDeclarations=len(rows),assertions=sum(r['assertions'] for r in rows),originalTests=rows,moves=moves,changedNativeFiles=[p for p in before if p in after and before[p]!=after[p]],addedNativeFiles=sorted(set(after)-set(before)),hostSourcesUnchanged=True,native=after,inputs={'scripts/r10/architecture-rust-assertions.py':sha(parser),'scripts/engine-product/layered/api-cleanup-audit.py':sha(__file__),'artifacts/engine-product/N11/api-cleanup-before-01/source.zip':sha(base/'source.zip')})
write_new(out/'result.json',report)
print(report['status'],len(rows),report['assertions'],'assertions',len(moves),'moves')
