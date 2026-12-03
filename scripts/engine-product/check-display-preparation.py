"""Run the explicit source-bound mixed display/pose equivalence fixture."""
from pathlib import Path
import json,hashlib,subprocess,tempfile,os,re
root=Path(__file__).resolve().parents[2]
out=Path(tempfile.mkdtemp(prefix='display-preparation-checks-',dir=root/'artifacts/engine-product/N08'))
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
fixture=read(root/'artifacts/engine-product/N08/host-services-verification-au51y6dh/after/baseline.json')['package']
assert sha(fixture['path'])==fixture['sha256']
paths=[root/p for p in subprocess.check_output(['rg','--files','crates','third-party'],cwd=root,text=True,encoding='utf8').splitlines() if Path(p).suffix in {'.rs','.wgsl','.toml','.lock'}]
paths += [Path(__file__),root/'Cargo.lock',root/'docs/development/contracts/N08-DISPLAY-PROJECTION-OWNER.json']
hashes={str(p):sha(p) for p in paths}
env=dict(os.environ,N08_DISPLAY_PACKAGE=fixture['path'])
command=['cargo','test','--locked','-p','ai-game-player','--bin','ai-game-player','display_preparation_ordinary_mixed_snapshot_palette_and_versioned_resources','--','--ignored','--nocapture','--test-threads=1']
report=dict(status='RUNNING',sourceHashes=hashes,fixture=fixture,command=command)
try:
    child=subprocess.run(command,cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW,timeout=600)
    (out/'mixed.log').write_bytes(child.stdout)
    summaries=re.findall(r'test result: (\w+)\. (\d+) passed; (\d+) failed; (\d+) ignored;',child.stdout.decode('utf8',errors='replace'))
    report.update(exitCode=child.returncode,summaries=summaries)
    assert child.returncode==0 and summaries==[('ok','1','0','0')],summaries
    for path,expected in hashes.items():assert sha(path)==expected,path
    observations=[json.loads(line[line.index('{'):]) for line in child.stdout.decode('utf8').splitlines() if '{' in line and 'display-projection-capture-observation/1' in line]
    assert len(observations)==1
    report.update(status='PASS_EXPLICIT_MIXED_EQUIVALENCE',actors=32,frames=12,observations=observations,checks=['exact snapshots','typed palette','owned later-world mutations','resource catalog','8MiB reservation'])
except Exception as e:report.update(status='FAIL',error=str(e))
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps(dict(out=str(out),status=report['status'],error=report.get('error'))))
if report['status']=='FAIL':raise SystemExit(1)
