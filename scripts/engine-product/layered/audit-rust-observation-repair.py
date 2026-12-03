"""Preserve every original Rust test assertion/identity against the dirty freeze."""
from pathlib import Path
import json,zipfile,sys
from sources import ROOT,native_sources,host_sources,sha,write_new
assert len(sys.argv)==2
out=ROOT/('artifacts/engine-product/N11/rust-repair-audit-'+sys.argv[1]);out.mkdir(exist_ok=False)
base=ROOT/'artifacts/engine-product/N11/rust-repair-before-01'
before=json.loads((base/'native.json').read_bytes());after=native_sources()
assert not before.keys()-after.keys()
assert host_sources()==json.loads((base/'host.json').read_bytes())
parser=ROOT/'scripts/r10/architecture-rust-assertions.py';scope={'__file__':str(parser)}
exec(parser.read_text(encoding='utf8').split('before={};after={};results=[];failures=[]')[0],scope)
functions=scope['functions'];assertions=scope['assertions'];rows=[];added=[]
with zipfile.ZipFile(base/'source.zip') as z:
 for path in before:
  if not path.endswith('.rs'):continue
  old=z.read(path).decode('utf8').replace('\r\n','\n');new=(ROOT/path).read_text(encoding='utf8')
  old_functions=functions(path,old);new_functions=functions(path,new)
  for name,body in old_functions.items():
   assert name in new_functions,name
   original=assertions(body);current=assertions(new_functions[name]);assert original==current,name
   rows.append({'id':name,'assertions':len(original),'status':'UNCHANGED'})
  added.extend(k for k in new_functions if k not in old_functions)
  assert old.count('#[ignore')==new.count('#[ignore'),path
 for path in after.keys()-before.keys():
  if path.endswith('.rs'):added.extend(functions(path,(ROOT/path).read_text(encoding='utf8')))
changes=[p for p in before if before[p]!=after[p]]
assert sorted(changes)==sorted(['crates/engine-runtime/src/native_execution.rs','crates/engine-runtime/src/admission/physics_source_tests/activity.rs','crates/engine-runtime/src/execution/tests/restore_definition.rs','crates/engine-application/src/execution/observation.rs'])
assert after.keys()-before.keys()=={'crates/engine-runtime/src/execution/tests/restore_definition/capture_origin.rs'}
assert len(added)==4
report={'status':'PASS_ORIGINAL_ASSERTIONS_AND_IGNORES_PRESERVED','testDeclarations':len(rows),'assertions':sum(r['assertions'] for r in rows),'originalTests':rows,'newTests':sorted(added),'changedNativeFiles':changes,'addedNativeFiles':sorted(after.keys()-before.keys()),'hostSourcesUnchanged':True,'native':after,'inputs':{str(Path(__file__).resolve().relative_to(ROOT)).replace('\\','/'):sha(__file__),'scripts/r10/architecture-rust-assertions.py':sha(parser),'artifacts/engine-product/N11/rust-repair-before-01/source.zip':sha(base/'source.zip')},'scope':'Original macros, ignore attributes and test identities remain exact. Restore zero-origin assertion has an explicit local test-only, exact-cost projection; production counter remains 1.'}
write_new(out/'result.json',report)
print(json.dumps({k:report[k] for k in ['status','testDeclarations','assertions','newTests']},ensure_ascii=False))
