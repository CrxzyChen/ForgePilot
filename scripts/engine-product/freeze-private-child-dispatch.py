"""Freeze primitive child dispatch elimination before changing the private owner."""
import hashlib,json,pathlib,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
contract=root/'docs/development/contracts/N08-PRIVATE-CHILD-DISPATCH.json';assert not contract.exists()
source=root/'studio/workspace/native-runtime-publication.ts';out=pathlib.Path(tempfile.mkdtemp(prefix='private-child-before-',dir=base));snapshot=out/source.name;snapshot.write_bytes(source.read_bytes())
spec=dict(identity='n08-private-child-dispatch/1',status='FROZEN_BEFORE_IMPLEMENTATION',sources=[dict(path=str(source),snapshot=str(snapshot),sha256=hashlib.sha256(snapshot.read_bytes()).hexdigest())],
 baseline='artifacts/engine-product/N08/private-own-traversal-progress-tz_97ybt/result.json',
 change='Keep Object.values eager ordered capture. Inside the loop, call consume only for truthy object children. The original first consume branch returns primitive/null/function leaves unchanged and its return is unused here. Root admission stays unchanged; every object still runs the same ownership/cycle/prototype/freeze/proof path.',
 invariants=['No new storage/cache, no changed ownership or admission, no skipped numeric validation.','Generic copier and eager getter semantics unchanged; private eager capture also retained.','Normalcomposition,READusage,allnumeric/GLchecks,2prechecks and100msbudget unchanged.'],
 validation=['Exact current-baseline differential of136Worker ticks/137snapshots and existing graphfailure/genericisolation cases.','Separate instrumented modules count consume calls; CPU microbenchmarks use uninstrumented modules.','Private eager property capture and primitive-leaf identity/NaN/signedzero tests.','Original publication/MessagePort lifecycle checks,types/lint,ordinary120input andadjacentcontrol before adoption.'])
contract.write_bytes((json.dumps(spec,ensure_ascii=False,indent=2)+'\n').encode());print(contract)
