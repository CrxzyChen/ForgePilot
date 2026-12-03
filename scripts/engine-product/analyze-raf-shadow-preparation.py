"""Validate the separate preparation phase without equating it to off-RAF time."""
import copy,hashlib,json,math,pathlib,statistics,sys
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(values):
 v=sorted(values);return dict(samples=len(v),p50=statistics.median(v),p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1])
def analyze(rows):
 assert 0<len(rows)<=128
 assert all(a['tick']<=b['tick'] for a,b in zip(rows,rows[1:]))
 ordinary=[]
 for row in rows:
  assert all(math.isfinite(v) and v>=0 for k in ['phases','subcosts','work'] for v in row[k].values())
  assert abs(sum(row['phases'].values())-row['elapsedMs'])<.001
  if row['work'].get('retained_picture'):continue
  count=row['work']['shadow_casters_before_draw_barrier'];assert isinstance(count,int) and count>0
  p=row['phases'];driver=row['subcosts']['shadow_driver_submission'];assert driver<=p['shadow_prepare_submit']+.001
  ordinary.append(dict(tick=row['tick'],casters=count,active=row['elapsedMs'],preparation=p['shadow_caster_prepare'],shadowAfterBarrier=p['shadow_prepare_submit'],shadowDriver=driver,visibility=p['visibility_prepare'],postBarrier=sum(p[k] for k in ['shadow_prepare_submit','visibility_prepare','lights','main_draw','overlay_composite','completion'])))
 assert ordinary
 return dict(frames=ordinary,summary={k:stats([r[k] for r in ordinary]) for k in ordinary[0] if k!='tick'})
path=pathlib.Path(sys.argv[1]);raw=read(path);phases=pathlib.Path(raw['cpuPhases']['path']);assert sha(phases)==raw['cpuPhases']['sha256']
assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
rows=read(phases);result=analyze(rows);assert len(result['frames'])==raw['cpuPhases']['summary']['ordinary']
index=next(i for i,r in enumerate(rows) if not r['work'].get('retained_picture'));negative=[]
for name,mutate in [('overflow',lambda r:r.extend(copy.deepcopy(r))),('wrong-phase-sum',lambda r:r[index].__setitem__('elapsedMs',r[index]['elapsedMs']+1)),('missing-preparation',lambda r:r[index]['phases'].pop('shadow_caster_prepare')),('missing-casters',lambda r:r[index]['work'].pop('shadow_casters_before_draw_barrier')),('negative-cost',lambda r:r[index]['subcosts'].__setitem__('shadow_driver_submission',-1)),('tick-reversal',lambda r:r[1].__setitem__('tick',r[0]['tick']-1))]:
 bad=copy.deepcopy(rows);mutate(bad)
 try:analyze(bad)
 except (AssertionError,KeyError):negative.append(name)
 else:raise AssertionError(name)
record=dict(identity='n08-raf-shadow-preparation-analysis/1',status='PREPARATION_BEFORE_DRAW_BARRIER_VALIDATED_NOT_QUALIFICATION',raw=str(path),retainedFrames=len(rows),ordinaryFrames=len(result['frames']),negativeControls=negative,**result,
 limits=['Terminal128 ring and first20 scalar trace are not all120 stage attribution.','Before draw barrier does not guarantee before RAF: the same generator may be resumed by a RAF callback.','Preparation may upload resources; it is not pure CPU. No total-work reduction or stable latency causality claim.','Do not subtract phase quantiles or add nested driver cost. Active wall time is not GPU or compositor completion.'],
 hashes={str(p.resolve()):sha(p) for p in [path,phases,pathlib.Path(__file__),pathlib.Path('docs/development/contracts/N08-RAF-SHADOW-PREPARATION.json')]})
out=path.parent/'raf-shadow-preparation-analysis.json';assert not out.exists();out.write_bytes((json.dumps(record,indent=2)+'\n').encode());print(json.dumps({k:v for k,v in record.items() if k not in ['frames','hashes']}))
