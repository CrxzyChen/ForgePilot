"""Validate actual input pixels and keep collection success separate from budget success."""
import colorsys,copy,hashlib,json,math,pathlib,statistics,sys,tempfile
from PIL import Image
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(values):
 if not values:return None
 v=sorted(values);return dict(samples=len(v),p50=statistics.median(v),p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1])
def validate(raw):
 assert raw['status']=='PASS' and len(raw['inputs'])==120
 assert raw['warmup']['tick']>=600 and raw['warmup']['drained']
 assert raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
 assert raw['retirement']['checked']==13 and raw['retirement']['alive']==[]
 assert raw['staleIdentityRejected'] and raw['beforeGeometry']['dpi']==1
 assert raw['beforeGeometry']['webgl']==dict(lost=False,width=1280,height=720)
 assert raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
 assert raw['audioClosed']['liveCursors']==0 and raw['audioClosed']['starts']==raw['audioClosed']['stops']
 audits=set();previous=0;files=[]
 for index,row in enumerate(raw['inputs']):
  assert row['index']==index and row['value']==(1 if index%2==0 else 0)
  a=row['ack'];assert a['action']=='render:marker' and a['value']==row['value'] and a['source']=='automation'
  assert a['inputSequence']==previous+1;previous=a['inputSequence'];audits.add(a['auditId'])
  assert row['before']['status']=='running' and row['after']['tick']>a['tick'] and int(row['after']['renderTick'])>a['tick']
  assert row['after']['resourceError'] is None
  assert row['startedAt']<=row['ackedAt']<=row['accepted']['completedAt']
  assert abs(row['upperBoundMs']-(row['accepted']['completedAt']-row['startedAt']))<1e-8
  assert row['accepted']==row['attempts'][-1] and 1<=len(row['attempts'])<=128
  for sample in row['attempts']:
   image=Image.open(sample['png']);assert image.size==(1,1);rgb=list(image.convert('RGB').getpixel((0,0)));assert rgb==sample['rgb']
   hue,sat,value=colorsys.rgb_to_hsv(*(v/255 for v in rgb));assert abs(sample['hue']-hue*360)<1e-8
   assert sample['visible']==(value*255>40 and sat>.2)
   assert sample['startedAt']<=sample['receivedAt']<=sample['completedAt']
   assert abs(sample['observerMs']-(sample['completedAt']-sample['startedAt']))<1e-8
   files.append(sample['png'])
  sample=row['accepted'];assert sample['visible'] and (180<=sample['hue']<=240 if row['value'] else 30<=sample['hue']<=60)
 assert len(audits)==1
 upper=stats([r['upperBoundMs'] for r in raw['inputs']]);assert abs(upper['p95']-raw['inputSummary']['p95UpperBoundMs'])<1e-8
 assert raw['inputSummary']['budget']==('PASS' if upper['p95']<=100 else 'FAIL')
 clip=raw['pixelClip'];full=Image.open(raw['coldPixel']['png']);assert full.size==(1,1)
 return files
path=pathlib.Path(sys.argv[1]);raw=read(path);files=validate(raw)
ledger=read(path.parent/'ledger.json')['report'];assert ledger['status']==ledger['completionClock']['status']=='COMPLETE'
assert ledger['omitted']==ledger['completionClock']['omitted']==0
assert len(ledger['commits'])==len(ledger['completionClock']['commits'])==ledger['afterTick']
assert [x['tick'] for x in ledger['commits']]==list(range(1,ledger['afterTick']+1))
clock=[int(x['completedAtNs']) for x in ledger['completionClock']['commits']];assert all(b>=a for a,b in zip(clock,clock[1:]))
negative=[]
for name,change in [('short-sample-count',lambda r:r['inputs'].pop()),('false-budget',lambda r:r['inputSummary'].__setitem__('budget','FAIL' if r['inputSummary']['budget']=='PASS' else 'PASS')),('wrong-input-sequence',lambda r:r['inputs'][2]['ack'].__setitem__('inputSequence',999)),('wrong-upper-bound',lambda r:r['inputs'][0].__setitem__('upperBoundMs',0)),('false-retirement',lambda r:r['retirement']['alive'].append(1))]:
 corrupt=copy.deepcopy(raw);change(corrupt)
 try:validate(corrupt)
 except AssertionError:negative.append(name)
 else:raise AssertionError(name)
trace=raw.get('presentationInputTrace');causal=None
if trace:
 assert trace['version']=='n08-current-presentation-queue/1' and trace['overflow']==0 and len(trace['rows'])<=32768
 times=raw['inputRendererTimes'];assert len(times)==120
 latency=[]
 for i,t in enumerate(times[:20]):
  assert t['started']<=t['ended'] and t['tick']==raw['inputs'][i]['ack']['tick']
  eligible=[r for r in trace['rows'] if r[0]==6 and r[1]>=t['started'] and r[3]>t['tick'] and r[4]==0]
  assert eligible,(i,t)
  latency.append(min(r[1] for r in eligible)-t['started'])
 causal=dict(rows=len(trace['rows']),work=trace['work'],rendererIpcToFirstDraw=stats(latency),perInputDrawMs=latency,scope='Same-renderer clock: command invocation to first successful newer Tick draw submission; not compositor completion.')
record=dict(identity='n08-current-queue-input-validation/1',status='COLLECTION_VALIDATED',budget=raw['inputSummary']['budget'],qualification='NARROW_120_SAMPLE_MIXED_DPI1_UPPER_BOUND_ONLY' if raw['inputSummary']['budget']=='PASS' else 'FAILED_100MS_INPUT_UPPER_BOUND',raw=str(path),warmup=raw['warmup'],commits=ledger['afterTick'],upperBoundMs=stats([r['upperBoundMs'] for r in raw['inputs']]),commandMs=stats([r['ackedAt']-r['startedAt'] for r in raw['inputs']]),acceptedObserverMs=stats([r['accepted']['observerMs'] for r in raw['inputs']]),attempts=stats([len(r['attempts']) for r in raw['inputs']]),negativeControls=negative,causal=causal,hashes={str(p):sha(p) for p in [path,path.parent/'ledger.json',pathlib.Path(__file__),*files]})
out=path.parent/'current-queue-input-validation.json';assert not out.exists();out.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8');print(json.dumps({k:v for k,v in record.items() if k!='hashes'}))
