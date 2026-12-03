"""Capture each actual Cargo test target, including failures and ignored cases."""
from pathlib import Path
import argparse,json,os,re,subprocess
from sources import ROOT,native_sources,write_new,sha
from test_log import parse

p=argparse.ArgumentParser()
p.add_argument('attempt')
p.add_argument('packages',nargs='+')
p.add_argument('--static-resource-artifacts',action='store_true')
a=p.parse_args()
assert all(re.fullmatch('[a-z0-9-]+',v) for v in [a.attempt,*a.packages])
assert len(set(a.packages))==len(a.packages)
out=ROOT/'artifacts/engine-product/N11'/('tests-'+a.attempt)
out.mkdir(parents=True,exist_ok=False)
before=native_sources()
write_new(out/'sources.json',before)
environment={}
if a.static_resource_artifacts:
 (out/'static-resources').mkdir()
 environment['AIGAME_STATIC_RESOURCE_ARTIFACTS']=str(out/'static-resources')
write_new(out/'method.json',{'scriptSha256':sha(__file__),'collectorSha256':sha(Path(__file__).with_name('sources.py')),'parserSha256':sha(Path(__file__).with_name('test_log.py')),'packages':a.packages,'environmentOverrides':environment,'ignoredPolicy':'Original ignored cases remain ignored and unqualified; actual identities and summaries are retained.'})
runs=[]
for package in a.packages:
 command=['cargo','test','--locked','--offline','-p',package,'--all-targets','--no-fail-fast','--','--test-threads=1']
 print('TEST '+package,flush=True)
 log=out/(package+'.log')
 with log.open('x',encoding='utf8') as stream:
  result=subprocess.run(command,cwd=ROOT,stdout=stream,stderr=subprocess.STDOUT,env=dict(os.environ,**environment))
 text=log.read_text(encoding='utf8')
 cases,summaries=parse(text)
 run={'package':package,'command':command,'exit':result.returncode,'cases':cases,'summaries':summaries,'logSha256':sha(log)}
 runs.append(run)
 write_new(out/(package+'.json'),run)
 print(json.dumps({'package':package,'exit':result.returncode,'cases':len(cases),'summaries':summaries}),flush=True)
after=native_sources()
unchanged=before==after
passed=unchanged and all(r['exit']==0 and r['summaries'] and all(not s['failed'] and not s['filtered'] for s in r['summaries']) for r in runs)
report={'version':'n11-rust-tests/1','status':'PASS_SCOPED' if passed else 'FAIL','runs':runs,'sourcesUnchanged':unchanged,'mismatches':[p for p in before.keys()|after.keys() if before.get(p)!=after.get(p)],'ignored':[{'package':r['package'],**c} for r in runs for c in r['cases'] if c['status'].startswith('ignored')],'qualification':'Actual package tests only; no ordinary path or performance qualification inferred.'}
write_new(out/'result.json',report)
print('RESULT '+str(out)+' '+report['status'],flush=True)
raise SystemExit(0 if passed else 1)
