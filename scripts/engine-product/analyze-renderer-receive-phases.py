"""Validate disjoint callback phases; never infer pre-handler queue duration."""
import copy,hashlib,json,math,pathlib,sys
raw_path=pathlib.Path(sys.argv[1]).resolve();raw=json.loads(raw_path.read_text(encoding='utf8'));path=pathlib.Path(raw['cpuPhases']['path']);rows=json.loads(path.read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
assert sha(path)==raw['cpuPhases']['sha256']
keys={'expand','apply','own','commit','publish','ack','other'}
def valid(rows):
 assert 0<len(rows)<=2048
 for i,r in enumerate(rows):
  assert isinstance(r['tick'],int) and raw['warmupRuntime']['tick']<=r['tick']<=raw['finalRuntime']['tick']
  assert set(r['phases'])==keys and r['subcosts']=={} and set(r['work'])=={'serial'}
  assert isinstance(r['work']['serial'],int) and r['work']['serial']>0
  assert all(isinstance(v,(int,float)) and math.isfinite(v) and v>=0 for v in [r['elapsedMs'],*r['phases'].values()])
  assert abs(sum(r['phases'].values())-r['elapsedMs'])<.001
  if i:assert r['tick']>=rows[i-1]['tick'] and r['work']['serial']>rows[i-1]['work']['serial']
valid(rows);assert len(raw['inputs'])==120 and raw['retirement']=={'checked':13,'alive':[]}
negative=[]
for name,mutate in [('false-elapsed',lambda r:r[0].update(elapsedMs=r[0]['elapsedMs']+1)),('duplicate-serial',lambda r:r[1]['work'].update(serial=r[0]['work']['serial'])),('missing-phase',lambda r:r[0]['phases'].pop('own')),('nonfinite-phase',lambda r:r[0]['phases'].update(own=float('nan'))),('overflow',lambda r:r.extend(copy.deepcopy(r[:1])*2048))]:
 bad=copy.deepcopy(rows);mutate(bad)
 try:valid(bad)
 except AssertionError:negative.append(name)
 else:raise AssertionError(name)
def stats(values):
 a=sorted(values);return dict(samples=len(a),p50=a[math.ceil(len(a)*.5)-1],p95=a[math.ceil(len(a)*.95)-1],maximum=a[-1],total=sum(a))
report=dict(identity='n08-renderer-receive-phase-analysis/1',status='MEASURED_CALLBACKS_NOT_QUALIFIED',rows=len(rows),tickRange=[rows[0]['tick'],rows[-1]['tick']],elapsed=stats([r['elapsedMs'] for r in rows]),phases={k:stats([r['phases'][k] for r in rows]) for k in sorted(keys)},negativeControls=negative,scope='Whole existing JS receive callback and disjoint subphases. Excludes event deserialization and queue waiting before callback; no clock subtraction or pure queue/GC attribution. Instrumented input is not performance qualification.',hashes={str(p.resolve()):sha(p) for p in [raw_path,path,pathlib.Path(__file__),pathlib.Path('docs/development/contracts/N08-RENDERER-RECEIVE-PHASES.json')]})
output=raw_path.parent/'renderer-receive-phase-analysis.json';assert not output.exists();output.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8');print(json.dumps({k:v for k,v in report.items() if k not in ['hashes','phases']}))
