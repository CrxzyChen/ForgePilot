"""Build a bound ordinary Player or its real tests; preserve failed attempts."""
from pathlib import Path
import argparse,json,subprocess,shutil
from sources import ROOT,native_sources,write_new,sha
p=argparse.ArgumentParser();p.add_argument("kind",choices=["ordinary","player-tests"]);p.add_argument("attempt");a=p.parse_args()
assert a.attempt and all(c.islower() or c.isdigit() or c=="-" for c in a.attempt)
out=ROOT/"artifacts/engine-product/N11"/("build-"+a.kind+"-"+a.attempt);out.mkdir(parents=True,exist_ok=False)
before=native_sources();write_new(out/"sources.json",before)
command=(["cargo","build","--release","--locked","--offline","-p","ai-game-player","--bin","ai-game-player","--message-format=json"] if a.kind=="ordinary" else
 ["cargo","--config","profile.test.package.ai-game-player.incremental=false","--config","profile.test.package.ai-game-player.debug=0","test","--locked","--offline","-p","ai-game-player","--bin","ai-game-player","--no-run","--message-format=json"])
write_new(out/"method.json",{"command":command,"contract":{"path":"docs/development/contracts/N11-01-LAYERED-BASELINE.md","sha256":sha(ROOT/"docs/development/contracts/N11-01-LAYERED-BASELINE.md")},"scriptSha256":sha(__file__),"collectorSha256":sha(Path(__file__).with_name("sources.py"))})
print("BUILD "+str(out),flush=True)
with (out/"build.log").open("x",encoding="utf8") as log:run=subprocess.run(command,cwd=ROOT,stdout=log,stderr=subprocess.STDOUT)
after=native_sources()
terminal={"exit":run.returncode,"sourcesUnchanged":before==after,"mismatches":[p for p in before.keys()|after.keys() if before.get(p)!=after.get(p)]}
write_new(out/"terminal.json",terminal)
if run.returncode or before!=after:print(json.dumps(terminal));raise SystemExit(1)
rows=[]
for line in (out/"build.log").read_text(encoding="utf8").splitlines():
 try:row=json.loads(line)
 except ValueError:continue
 if row.get("reason")=="compiler-artifact":rows.append(row)
products=[r for r in rows if r.get("executable") and r["target"]["name"]=="ai-game-player" and bool(r["profile"]["test"])==(a.kind=="player-tests")]
assert len(products)==1
backends=[r for r in rows if r["target"]["name"] in ("rapier3d","rapier2d","parry3d","wgpu_hal")]
assert {r["target"]["name"] for r in backends}=={"rapier3d","rapier2d","parry3d","wgpu_hal"}
for r in backends:assert Path(r["target"]["src_path"]).resolve().is_relative_to(ROOT/"third-party"/r["target"]["name"].replace("_","-"))
name="player.exe" if a.kind=="ordinary" else "player-tests.exe"
shutil.copyfile(products[0]["executable"],out/name)
write_new(out/"binding.json",{"version":"n11-build/1","sources":before,"executable":name,"sha256":sha(out/name),"buildProfile":"release" if a.kind=="ordinary" else "test","terminal":terminal,"command":command,"product":products[0],"backends":backends,"buildLogSha256":sha(out/"build.log")})
print("BOUND "+str(out/name),flush=True)
