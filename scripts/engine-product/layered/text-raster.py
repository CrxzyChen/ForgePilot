"""Run the preserved three-scale UI raster diagnostic on a bound release."""
import argparse,json,subprocess
from pathlib import Path
from sources import ROOT,native_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--binding',required=True);p.add_argument('--baseline',action='store_true');a=p.parse_args()
out=ROOT/('artifacts/engine-product/N11/text-raster-'+a.attempt);out.mkdir(exist_ok=False)
b=ROOT/a.binding;binding=json.loads(b.read_bytes());exe=b.parent/binding['executable']
expected=json.loads((ROOT/'artifacts/engine-product/N11/text-before-01/native.json').read_bytes()) if a.baseline else native_sources()
assert expected==binding['sources'] and sha(exe)==binding['sha256']
fixture=ROOT/'artifacts/engine-functional/r16-mixed-player-dpi150-input-journey/run-BzCdwy/fixture/neutral-ui-audio/input.player.json'
native=json.loads(fixture.read_bytes())['runtime']['native'];request=dict(bundle=native['ui'],actions=native['program']['input_actions'],registry=native['program']['registry'],resources=native['resources'])
inputs={str(f):sha(f) for f in fixture.parent.rglob('*') if f.is_file()};write_new(out/'fixtures.json',inputs);write_new(out/'request.json',request)
cmd=[str(exe),'--inspect-ui-raster-v2-stdin',str(fixture.parent),'--ui-raster-output',str(out/'gpu')]
current=native_sources();r=subprocess.run(cmd,input=(out/'request.json').read_bytes(),capture_output=True,cwd=ROOT,timeout=180)
(out/'stdout.txt').write_bytes(r.stdout);(out/'stderr.txt').write_bytes(r.stderr)
value=json.loads(r.stdout) if r.returncode==0 else None
write_new(out/'result.json',{'status':'PASS' if r.returncode==0 and len(value['modes'])==3 else 'FAIL','exit':r.returncode,'binding':a.binding,'bindingSha256':sha(b),'sourcesUnchanged':current==native_sources(),'fixturesUnchanged':all(sha(f)==h for f,h in inputs.items()),'report':value,'pixels':{f.name:sha(f) for f in (out/'gpu').glob('*.png')},'scriptSha256':sha(__file__)})
print(out,r.returncode,'modes',None if value is None else len(value['modes']))
