"""Check actual callback work and same-renderer fence containment, not GPU queue time."""
import copy,hashlib,json,math,pathlib,sys
raw_path=pathlib.Path(sys.argv[1]).resolve();raw=json.loads(raw_path.read_text(encoding='utf8'));path=pathlib.Path(raw['selectedValidation']['path']);rows=json.loads(path.read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
assert sha(path)==raw['selectedValidation']['sha256']
trace=raw['presentationInputTrace'];assert trace['overflow']==0 and trace['gpu']['rows'] and not trace['gpu']['errors'] and trace['gpu']['live']==0
starts={r[2]:r[1] for r in trace['rows'] if r[0]==3};ends={r[2]:r[1] for r in trace['rows'] if r[0]==4};trace_end=max(r[1] for r in trace['rows'])
keys={'scratch','readback','glCheck','numeric','commit','other'}
def valid(rows):
 assert 0<len(rows)<=2048
 pairs=[];outside=[]
 for i,r in enumerate(rows):
  assert set(r['costs'])==keys and all(isinstance(v,(int,float)) and math.isfinite(v) and v>=0 for v in [r['start'],r['end'],r['elapsedMs'],*r['costs'].values()])
  assert r['end']>=r['start'] and abs(r['end']-r['start']-r['elapsedMs'])<.001 and abs(sum(r['costs'].values())-r['elapsedMs'])<.001
  assert r['work']==dict(requests=128,reads=1,readbackBytes=3145728,scratchBytes=3145728,numericBytes=3145728,segments=128,completed=1,failed=0)
  if i:assert r['start']>=rows[i-1]['end']
  matched=[k for k,t in starts.items() if k in ends and t<=r['start']+.001 and ends[k]>=r['end']-.001]
  if r['start']<=trace_end:assert len(matched)==1;pairs.append(dict(row=i,fenceId=matched[0]))
  else:assert not matched;outside.append(i)
 assert pairs
 return pairs,outside
pairs,outside=valid(rows);negative=[]
for name,mutate in [('false-elapsed',lambda r:r[0].update(elapsedMs=r[0]['elapsedMs']+1)),('wrong-bytes',lambda r:r[0]['work'].update(numericBytes=0)),('missing-cost',lambda r:r[0]['costs'].pop('scratch')),('nonfinite-cost',lambda r:r[0]['costs'].update(numeric=float('nan'))),('reordered',lambda r:r.reverse()),('overflow',lambda r:r.extend(copy.deepcopy(r[:1])*2048)),('wrong-fence-interval',lambda r:r[0].update(start=0,end=r[0]['elapsedMs']))]:
 bad=copy.deepcopy(rows);mutate(bad)
 try:valid(bad)
 except AssertionError:negative.append(name)
 else:raise AssertionError(name)
def stats(values):
 a=sorted(values);return dict(samples=len(a),p50=a[math.ceil(len(a)*.5)-1],p95=a[math.ceil(len(a)*.95)-1],maximum=a[-1],total=sum(a))
assert len(raw['inputs'])==120 and raw['retirement']=={'checked':13,'alive':[]}
report=dict(identity='n08-selected-validation-phase-analysis/1',status='MEASURED_CALLBACKS_NOT_QUALIFIED',rows=len(rows),elapsed=stats([r['elapsedMs'] for r in rows]),costs={k:stats([r['costs'][k] for r in rows]) for k in sorted(keys)},workTotals={k:sum(r['work'][k] for r in rows) for k in rows[0]['work']},matchedFences=pairs,afterTraceRows=outside,negativeControls=negative,scope='Existing async pool completion callbacks only; no submission or asynchronous suspension. Final callbacks after trace stopped are explicit and excluded from fence correspondence. GPU intervals and CPU spans are never subtracted. Instrumented input is not performance qualification.',hashes={str(p.resolve()):sha(p) for p in [raw_path,path,pathlib.Path(__file__),pathlib.Path('docs/development/contracts/N08-SELECTED-VALIDATION-PHASES.json')]})
output=raw_path.parent/'selected-validation-phase-analysis.json';assert not output.exists();output.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8');print(json.dumps({k:v for k,v in report.items() if k not in ['hashes','costs','matchedFences']}))
