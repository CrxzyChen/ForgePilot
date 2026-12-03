"""Freeze existing assertions, actual owners and source without accepting implementation."""
from pathlib import Path
import json,subprocess,zipfile,re
from sources import ROOT,native_sources,host_sources,write_new,sha
OUT=ROOT/"artifacts/engine-product/N11/baseline-20261111"
OUT.mkdir(parents=True,exist_ok=False)
native=native_sources();host=host_sources()
plan=json.loads((ROOT/"docs/development/ENGINE-PLAN.json").read_text(encoding="utf8"))
write_new(OUT/"native-sources.json",native);write_new(OUT/"host-sources.json",host)
metadata=json.loads(subprocess.check_output(["cargo","metadata","--locked","--offline","--no-deps","--format-version","1"],cwd=ROOT,text=True))
write_new(OUT/"cargo-metadata.json",metadata)
write_new(OUT/"plan-before.json",plan)
write_new(OUT/"module-owners.json",plan["architectureRevision"]["layeredTarget"]["moduleMigrations"])
tests=[]
for path,digest in native.items():
 if path.endswith(".rs"):
  text=(ROOT/path).read_text(encoding="utf8")
  names=re.findall(r"#\[test\](?:\s*#\[[^\]]+\])*\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)",text)
  if names:tests.append({"path":path,"sha256":digest,"testNames":names})
write_new(OUT/"assertion-sources.json",{"scope":"Full source bytes retained in source.zip; lexical test names aid lookup, not test execution/coverage.","files":tests})
with zipfile.ZipFile(OUT/"source.zip","x",compression=zipfile.ZIP_DEFLATED,compresslevel=1) as z:
 for path in sorted(native.keys()|host.keys()):z.write(ROOT/path,path)
assert native_sources()==native and host_sources()==host,"Source changed during freeze"
failure=ROOT/"artifacts/r10-architecture/P68-01/run-2xVSqy/result.json"
write_new(OUT/"known-failures.json",{"architecture":{"path":str(failure.relative_to(ROOT)),"sha256":sha(failure),"status":"FAIL","failedCase":"P68-01-C1","reason":"Missing changesets/process-profile.ts imported by preview-executor.ts; original 3/4 passing preserved."},"performance":"NOT_QUALIFIED","runtime":"NOT_RUN_BY_SOURCE_FREEZE","originalPlan":"plan-before.json"})
versions={cmd:subprocess.check_output([cmd,"--version"],cwd=ROOT,text=True).strip() for cmd in ("cargo","rustc","node","python")}
write_new(OUT/"freeze.json",{"version":"n11-source-freeze/1","status":"FROZEN_NOT_RUNTIME_ACCEPTANCE","nativeFiles":len(native),"hostFiles":len(host),"assertionFiles":len(tests),"snapshotSha256":sha(OUT/"source.zip"),"versions":versions,"scriptSha256":sha(__file__),"sourcesScriptSha256":sha(Path(__file__).with_name("sources.py"))})
print(json.dumps({"out":str(OUT),"nativeFiles":len(native),"hostFiles":len(host),"assertionFiles":len(tests)}))
