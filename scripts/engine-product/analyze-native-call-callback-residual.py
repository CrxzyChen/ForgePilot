"""Map residual callback wall occupancy without assigning unknown native self CPU."""
from pathlib import Path
import collections,hashlib,importlib.util,json,sys

folder=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
report=read(folder/'native-call-task-attribution-analysis.json')
cache=read(folder/'native-cache-task-scopes-analysis.json')
assert len(report['negativeControls'])==12 and len(cache['negativeControls'])==4
hashes={}
for document in [report,cache]:
    for p,h in document['hashes'].items():
        assert sha(p)==h,p
        hashes[p]=h
helper=Path('scripts/engine-product/analyze-native-call-task-attribution.py').resolve()
spec=importlib.util.spec_from_file_location('calls',helper)
calls=importlib.util.module_from_spec(spec);spec.loader.exec_module(calls)
union=calls.parent.union
length=calls.parent.length
clip=calls.parent.clip

def subtract(intervals,covered):
    result=[]
    for a,b in union(intervals):
        cursor=a
        for l,h in clip(covered,a,b):
            if cursor<l:result.append((cursor,l))
            cursor=max(cursor,h)
        if cursor<b:result.append((cursor,b))
    return result

assert subtract([(0,10)],[(2,4),(3,8)])==[(0,2),(8,10)]
assert subtract([(0,3),(5,8)],[(1,6)])==[(0,1),(6,8)]
trace=read(folder/'cadence-browser-trace.json')['traceEvents']
marks=sorted([e for e in trace if e.get('name')in ['n08-cadence-start','n08-cadence-end']],key=lambda e:e['ts'])
assert len(marks)==2
lo,hi=[e['ts']for e in marks]
spans=[e for e in trace if(e.get('pid'),e.get('tid'))==tuple(report['renderer'])and e.get('ph')=='X'and e.get('dur',0)>0 and e['ts']<hi and e['ts']+e['dur']>lo]

def grouped(windows,expected):
    # Match the first five categories of the admitted partition. Allocate
    # overlapping callback scopes to the innermost one, keeping missing metadata.
    priority=calls.priority[:5]
    covered=union((e['ts'],e['ts']+e['dur'])for e in spans if calls.category(e)in priority)
    scripts=sorted([e for e in spans if calls.category(e)=='script-enclosure-not-self'],key=lambda e:e['dur'])
    groups=collections.defaultdict(lambda:dict(ms=0,count=0))
    for e in scripts:
        occupied=[]
        for a,b in windows:occupied+=clip([(e['ts'],e['ts']+e['dur'])],a,b)
        exclusive=subtract(occupied,covered)
        if not exclusive:continue
        data=e.get('args',{}).get('data',{})
        frame={k:data.get(k)for k in ['url','functionName','lineNumber','columnNumber']}
        key=json.dumps(dict(event=e['name'],frame=frame),sort_keys=True)
        groups[key]['ms']+=length(exclusive)/1000
        groups[key]['count']+=1
        covered=union(covered+exclusive)
    result=[dict(**json.loads(k),**v)for k,v in groups.items()]
    assert abs(sum(r['ms']for r in result)-expected)<1e-6
    return sorted(result,key=lambda r:-r['ms'])

windows=union((s['start'],s['end'])for s in cache['segments'])
result=dict(status='RESIDUAL_CALLBACK_WALL_GROUPED_NOT_NATIVE_CPU',qualification='NOT_RUN',
    wholeWindow=grouped([(lo,hi)],report['wholeWindow']['exclusiveMs']['script-enclosure-not-self']),
    cacheWait=grouped(windows,cache['cacheWaitUnion']['exclusiveMs']['script-enclosure-not-self']),
    checks=['nested interval subtraction','disjoint interval subtraction','whole-window residual conservation','cache-wait residual conservation'],
    limitation='Innermost observed callback owner is an enclosure. Residual includes JS and uninstrumented native work; it is not exclusive instruction CPU. No sampleTraceId fragmentation. No duration extrapolation outside128-frame diagnostic.')
for p in [helper,Path('scripts/engine-product/analyze-cadence-window-v2.py').resolve(),Path(__file__).resolve()]+[folder/n for n in ['native-call-task-attribution-analysis.json','native-cache-task-scopes-analysis.json']]:
    hashes[str(p)]=sha(p)
result['hashes']=hashes
out=folder/'native-call-callback-residual.json'
with out.open('x',encoding='utf-8')as f:json.dump(result,f,indent=2);f.write('\n')
print(json.dumps({k:v for k,v in result.items()if k!='hashes'}))
