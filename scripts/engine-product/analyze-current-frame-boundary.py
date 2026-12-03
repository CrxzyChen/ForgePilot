"""Exact admitted-input to same-Tick viewport publication, before candidate start."""
import copy,hashlib,json,math,pathlib,statistics,sys
p=pathlib.Path(sys.argv[1]).resolve();read=lambda f:json.loads(f.read_text(encoding='utf8'))
raw=read(p);ap=p.parent/'input-publication-waits-analysis.json';a=read(ap)
sha=lambda f:hashlib.sha256(pathlib.Path(f).read_bytes()).hexdigest()
for f,h in a['hashes'].items():assert sha(f)==h
assert len(a['negativeControls'])==8 and len(a['originalNegativeControls'])==29
def analyze(r):
 rows=r['presentationInputTrace']['rows'];assert r['status']=='PASS' and not r['presentationInputTrace']['overflow']
 assert all(x[1]<=y[1] for x,y in zip(rows,rows[1:]))
 result=[]
 for input in a['cohort']:
  commits=[(i,e) for i,e in enumerate(rows) if e[0]==9 and e[4]==input['inputSequence']]
  assert len(commits)==1
  i,commit=commits[0];assert commit[3]==input['commitTick'] and commit[1]==input['commitAt']
  frames=[e for e in rows[i+1:] if e[0]==10 and e[3]>=commit[3]];assert frames
  frame=frames[0]
  # This analysis deliberately demands same Tick. Coalescing is not inferred.
  assert frame[3]==commit[3] and commit[1]<=frame[1]<=input['candidateStartAt']
  row=dict(inputSequence=input['inputSequence'],tick=commit[3],commitAt=commit[1],frameAt=frame[1],
    commitToFrameMs=frame[1]-commit[1],frameToCandidateMs=input['candidateStartAt']-frame[1])
  assert abs(row['commitToFrameMs']+row['frameToCandidateMs']-input['commitToStartMs'])<1e-6
  result.append(row)
 assert len(result)==120 and [x['inputSequence'] for x in result]==list(range(1,121))
 return result
rows=analyze(raw);negative=[]
for name,edit in [
 ('missing-frame',lambda r:r['presentationInputTrace'].__setitem__('rows',[e for e in r['presentationInputTrace']['rows'] if e[0]!=10])),
 ('wrong-frame-tick',lambda r:next(e for e in r['presentationInputTrace']['rows'] if e[0]==10 and e[3]==rows[0]['tick']).__setitem__(3,-1)),
 ('duplicate-commit',lambda r:r['presentationInputTrace']['rows'].append(next(e for e in r['presentationInputTrace']['rows'] if e[0]==9))),
 ('overflow',lambda r:r['presentationInputTrace'].__setitem__('overflow',1))]:
 r=copy.deepcopy(raw);edit(r)
 try:analyze(r)
 except AssertionError:negative.append(name)
 else:raise AssertionError(name)
def stats(xs):
 xs=sorted(xs);return dict(samples=len(xs),mean=statistics.mean(xs),median=statistics.median(xs),p95=xs[math.ceil(.95*len(xs))-1],maximum=xs[-1])
record=dict(identity='n08-current-frame-boundary/1',status='FULL120_EXACT_TICK_ADMISSION_FRAME_AND_CANDIDATE_JOIN',qualification='NOT_RUN',
 commitToFrameMs=stats([r['commitToFrameMs'] for r in rows]),frameToCandidateMs=stats([r['frameToCandidateMs'] for r in rows]),
 publication=a['summary'],rows=rows,negativeControls=negative,originalNegativeControls=37,
 limitations=['Event9 is already-admitted store publication, not input dispatch or native simulation completion.',
  'Event10 is viewport frame-source assignment in the React layout effect, not visible pixels.',
  'Measurements retain diagnostics and observer overhead. Wait occupancy does not prove GPU execution time.'],
 hashes={str(f):sha(f) for f in [p,ap,pathlib.Path(__file__).resolve()]})
out=p.parent/'current-frame-boundary-analysis.json'
with out.open('x',encoding='utf8') as f:json.dump(record,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),commitToFrameMs=record['commitToFrameMs'],frameToCandidateMs=record['frameToCandidateMs'],negativeControls=len(negative)+37)))
