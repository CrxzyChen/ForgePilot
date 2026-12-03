"""Source-bound runtime capture and actual ordinary package boundary checks."""
import hashlib,json,os,re,subprocess,sys,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[2]
out=Path(tempfile.mkdtemp(prefix='detached-pose-checks-',dir=root/'artifacts/engine-product/N08'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
fixture=json.loads((root/'artifacts/engine-product/N08/host-services-verification-sphkex4x/after/baseline.json').read_text())['package']
paths=[root/p for p in subprocess.check_output(['rg','--files','crates'],text=True).splitlines() if Path(p).suffix in {'.rs','.toml','.wgsl'}]
paths += [Path(__file__),root/'Cargo.lock',root/'Cargo.toml',root/'docs/development/contracts/N08-DETACHED-POSE-PREPARATION.json',Path(fixture['path'])]
hashes={str(p):sha(p) for p in paths}
assert sha(fixture['path'])==fixture['sha256']
report=dict(status='RUNNING',hashes=hashes,fixture=fixture,cases=[])
commands=[['cargo','test','--locked','-p','ai-game-runtime','--lib','animation_pose_port_tests','--','--test-threads=1'],
 ['cargo','test','--locked','-p','ai-game-runtime','--lib','animation_deformation_tests','--','--test-threads=1'],
 ['cargo','test','--locked','-p','ai-game-player','--bin','ai-game-player','native_pose_preparation::tests','--','--ignored','--test-threads=1']]
try:
 for i,command in enumerate(commands):
  print(json.dumps(dict(out=str(out),starting=command)),flush=True)
  child=subprocess.run(command,cwd=root,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,env={**os.environ,'N08_POSE_PACKAGE':fixture['path']},creationflags=subprocess.CREATE_NO_WINDOW,timeout=900)
  (out/f'{i}.log').write_bytes(child.stdout)
  counts=re.findall(r'test result: (\w+)\. (\d+) passed; (\d+) failed; (\d+) ignored;',child.stdout.decode('utf8',errors='replace'))
  report['cases'].append(dict(command=command,exit=child.returncode,counts=counts))
  assert child.returncode==0 and len(counts)==1 and counts[0][0]=='ok' and int(counts[0][1])>0 and counts[0][2]=='0',report['cases'][-1]
 for p,h in hashes.items():assert sha(p)==h,p
 report['status']='PASS_SOURCE_BOUND_CAPTURE_AND_ORDINARY_FIXTURE'
except Exception as e:report.update(status='FAIL',error=str(e))
finally:
 (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8');print(json.dumps(dict(out=str(out),status=report['status'],cases=report['cases'],error=report.get('error'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
