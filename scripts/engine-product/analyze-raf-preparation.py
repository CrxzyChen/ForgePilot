"""Per-frame CPU phase attribution; no summed quantiles or GPU-time claim."""
import copy,hashlib,json,math,pathlib,statistics,sys
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(v):
 v=sorted(v);return dict(samples=len(v),p50=statistics.median(v),p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1])
def analyze(rows):
 assert 0<len(rows)<=128
 for a,b in zip(rows,rows[1:]):assert a['tick']<=b['tick']
 ordinary=[]
 for row in rows:
  assert all(math.isfinite(v) and v>=0 for group in ['phases','subcosts','work'] for v in row[group].values())
  assert abs(sum(row['phases'].values())-row['elapsedMs'])<.001
  if row['work'].get('retained_picture'):continue
  p=row['phases'];driver=row['subcosts']['shadow_driver_submission'];shadow=p['shadow_prepare_submit']
  assert driver<=shadow+.001
  ordinary.append(dict(tick=row['tick'],active=row['elapsedMs'],shadowDriver=driver,shadowOther=max(0,shadow-driver),visibility=p['visibility_prepare'],postResource=sum(p[k] for k in ['shadow_prepare_submit','visibility_prepare','lights','main_draw','overlay_composite','completion']),preparationUpperBound=max(0,shadow-driver)+p['visibility_prepare']))
 assert ordinary
 return dict(frames=ordinary,summary={k:stats([r[k] for r in ordinary]) for k in ordinary[0] if k!='tick'})
path=pathlib.Path(sys.argv[1]);raw=read(path);cpu=raw['cpuPhases'];phases=pathlib.Path(cpu['path']);assert sha(phases)==cpu['sha256']
assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
rows=read(phases);result=analyze(rows);assert len(result['frames'])==cpu['summary']['ordinary']
negative=[]
for name,mutate in [('overflow',lambda r:r.extend(copy.deepcopy(r))),('wrong-phase-sum',lambda r:r[0].__setitem__('elapsedMs',r[0]['elapsedMs']+1)),('nested-exceeds-phase',lambda r:r[0]['subcosts'].__setitem__('shadow_driver_submission',r[0]['phases']['shadow_prepare_submit']+1)),('negative-cost',lambda r:r[0]['subcosts'].__setitem__('shadow_driver_submission',-1)),('tick-reversal',lambda r:r[1].__setitem__('tick',r[0]['tick']-1))]:
 bad=copy.deepcopy(rows);mutate(bad)
 try:analyze(bad)
 except AssertionError:negative.append(name)
 else:raise AssertionError(name)
record=dict(identity='n08-raf-preparation-analysis/1',status='TERMINAL_CPU_PHASES_VALIDATED_NOT_QUALIFICATION',raw=str(path),retainedFrames=len(rows),ordinaryFrames=len(result['frames']),negativeControls=negative,**result,
 limits=['Terminal128 ring is not all120input cohort; original scalar trace covers first20inputs.','shadowOther includes caster construction and state/uniform work; visibility includes target begin/clear. Their sum is an upper bound on potentially movable preparation, not proof that every operation is side-effect-free.','Per-frame subtraction only; nested subcosts never added to outer phases. CPU/driver wall time excludes explicit observer suspension; not GPUelapsed or presentation.'],
 hashes={str(p.resolve()):sha(p) for p in [path,phases,pathlib.Path(__file__),pathlib.Path('docs/development/contracts/N08-RAF-PREPARATION.json')]})
out=path.parent/'raf-preparation-analysis.json';assert not out.exists();out.write_bytes((json.dumps(record,indent=2)+'\n').encode());print(json.dumps({k:v for k,v in record.items() if k not in ['frames','hashes']}))
