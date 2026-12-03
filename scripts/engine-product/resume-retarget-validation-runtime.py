"""Reconcile current test nesting, retain the failed metadata gate, continue unrun stages."""
from pathlib import Path
import datetime,hashlib,json,re,shutil,subprocess
root=Path.cwd();base=root/"artifacts/engine-product/N08"
read=lambda p:json.loads(Path(p).read_text(encoding="utf-8"))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
out=base/"retarget-validation-runtime-ab1icxq9";iso=out/"isolated-root"
method=read(out/"method.json");sources=method["sourceHashes"]
for p,h in sources.items():assert sha(p)==h,p
old=read(out/"runs.json");assert len(old)==1 and old[0]["status"]=="FAIL" and old[0]["exit"]==0
assert sha(old[0]["log"])==old[0]["sha256"]
assert len(old[0]["cases"])==44 and all(s=="ok" for _,s in old[0]["cases"])
expected=set(method["expectedNames"][0]);controllers=set(method["expectedNames"][1])
actual={n.split("::")[-1] for n,_ in old[0]["cases"]}
assert actual==expected|controllers and len(expected)==40 and len(controllers)==4
controller_cases=[n for n,_ in old[0]["cases"] if n.split("::")[-1] in controllers]
assert all("native_program::animation_pose_port_tests::advance_controller_tests::" in n for n in controller_cases)
module=root/"crates/engine-runtime/src/native_program/animation_pose_port_tests.rs"
assert '#[path = "advance_controller_tests.rs"]\nmod advance_controller_tests;' in module.read_text(encoding="utf-8")
correction=dict(identity="n08-retarget-test-inventory-correction/1",original=str(out/"runs.json"),
                reason="Current source nests4advance_controller_tests under animation_pose_port_tests; animation_ filter ran all40+4, no failures/skips. Old literal40 metadata assertion failed. All passing tests reused, separately named4test stage redundant and not rerun.",
                actualCases=old[0]["cases"],source=str(module),sha256=sha(module),originalGateStatus="FAIL_METADATA_COUNT",
                status="CURRENT_SOURCE_ALL44_CASES_VERIFIED")
(out/"inventory-correction.json").write_text(json.dumps(correction,indent=2),encoding="utf-8")
corrected={**old[0],"status":"PASS","logHash":old[0]["sha256"],"inventoryCorrection":str(out/"inventory-correction.json")}
prepared_path=Path(method["prepared"]);prepared=read(prepared_path)
baseline_path=Path(method["baseline"]);exe=method["baselineExecutable"]
source=root/"scripts/engine-product/build-retarget-validation-runtime.py"
code=source.read_text(encoding="utf-8").split("runs=[]\n",1)[1]
code="runs=[corrected]\n"+code
for a,b in [
    ("for i in range(4):","for i in (2,3):"),
    ('out/"runs.json"','out/"runs-resumed.json"'),
    ('sha256=sha(log)','logHash=sha(log)'),
    ('str(Path(__file__).absolute()):sha(__file__)',
     'str(Path(__file__).absolute()):sha(__file__),str(source):sha(source),str(out/"inventory-correction.json"):sha(out/"inventory-correction.json"),str(out/"runs.json"):sha(out/"runs.json")'),
]:
    assert code.count(a)==1,a;code=code.replace(a,b)
(out/"resume-method.json").write_text(json.dumps(dict(source=str(source),sourceHash=sha(source),generated=code,scope="Original unrun session test and release build only; verified44tests reused; logHash field matches existing build receipt schema."),indent=2),encoding="utf-8")
exec(compile(code,str(source),"exec"))
