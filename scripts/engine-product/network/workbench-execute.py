"""Execute a prepared ordinary Workbench launch as its unprivileged owner."""
from pathlib import Path
import json,os,subprocess,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,host_sources,sha,write_new
out=ROOT/'artifacts/engine-product/N13'/('network-workbench-'+sys.argv[1]);launch=json.loads((out/'launch.json').read_bytes());bound=json.loads((out/'binding.json').read_bytes())
assert bound['native']==native_sources() and bound['host']==host_sources()
assert all(sha(Path(p))==h for p,h in bound['binaries'].items())
for p in [launch['executable'],launch['harness'],launch['environment']['N12_WORKBENCH_ENTRY']]:assert Path(p).resolve().is_relative_to(ROOT)
env=os.environ.copy();env.pop('ELECTRON_RUN_AS_NODE',None);env.pop('AI_GAME_NETWORK_SESSION',None);env['NODE_OPTIONS']='';env.update(launch['environment'])
with (out/'execution.log').open('x',encoding='utf8') as log:r=subprocess.run([launch['executable'],launch['harness']],env=env,stdout=log,stderr=subprocess.STDOUT,timeout=270)
unchanged=bound['native']==native_sources() and bound['host']==host_sources() and all(sha(Path(p))==h for p,h in bound['binaries'].items())
write_new(out/'terminal.json',dict(exit=r.returncode,sourcesUnchanged=unchanged));assert r.returncode==0 and unchanged
assert json.loads((out/'result.json').read_bytes())['status']=='PASS'
print('PASS prepared full Workbench')
