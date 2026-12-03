"""Bind fresh ordinary Host and harness sources to an already bound release."""
from pathlib import Path
import json,subprocess,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,host_sources,sha,write_new
binding=Path(sys.argv[1]).resolve();attempt=sys.argv[2];out=ROOT/'artifacts/engine-product/N13'/('network-run-'+attempt);out.mkdir()
native=native_sources();host=host_sources();b=json.loads(binding.read_bytes());assert b['sources']==native
methods={p.relative_to(ROOT).as_posix():sha(p) for p in Path(__file__).resolve().parent.iterdir() if p.is_file()}
write_new(out/'before.json',dict(native=native,host=host,methods=methods,binding=str(binding),bindingSha256=sha(binding)))
command=['node','scripts/engine-product/network/ordinary.mjs',str(binding),attempt]
with (out/'execution.log').open('x',encoding='utf8') as log:r=subprocess.run(command,cwd=ROOT,stdout=log,stderr=subprocess.STDOUT,timeout=400)
unchanged=native_sources()==native and host_sources()==host and all(sha(ROOT/p)==h for p,h in methods.items())
write_new(out/'result.json',dict(status='PASS' if r.returncode==0 and unchanged else 'FAIL',exit=r.returncode,sourcesUnchanged=unchanged,command=command,logSha256=sha(out/'execution.log')))
assert r.returncode==0 and unchanged
print('PASS bound ordinary network',attempt)
