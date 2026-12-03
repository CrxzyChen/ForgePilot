"""Validate input-scoped decoder stages inside the original main-thread RPC interval."""
import copy
import hashlib
import json
import math
import pathlib
import sys
from analyze_input_worker_support import timeline,validate

def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def stats(v):
    v=sorted(v);return dict(samples=len(v),p50=v[math.ceil(len(v)*.5)-1],p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1])
def analyze(rpc,raw):
    validate(rpc,raw);rows=[]
    names=['start','fields-expanded','layout-expanded','numbers-admitted','patch-applied','committed']
    for index,row in enumerate(rpc['rows']):
        main=dict(row['main']);stages=timeline(row['renderStages'],names)
        assert main['render-start']<=stages['start']<=stages['committed']<=main['render-end']
        durations={a+'->'+b:stages[b]-stages[a] for a,b in zip(names,names[1:])}
        durations['total']=main['render-end']-main['render-start']
        durations['outside-marked-phases']=durations['total']-sum(v for k,v in durations.items() if k!='total')
        assert durations['outside-marked-phases']>=-1e-7
        rows.append(dict(index=index,sequence=raw['inputs'][index]['ack']['inputSequence'],durationsMs=durations))
    return rows
if __name__=='__main__':
    path=pathlib.Path(sys.argv[1]);raw=read(path);rpc=raw['workerInputStages'];rows=analyze(rpc,raw);negative=[]
    for name,mutate in [
        ('missing-stage',lambda d:d['rows'][0]['renderStages'].pop()),
        ('duplicate-stage',lambda d:d['rows'][0]['renderStages'][1].__setitem__(0,'start')),
        ('before-main-call',lambda d:d['rows'][0]['renderStages'][0].__setitem__(1,0)),
        ('after-main-return',lambda d:d['rows'][0]['renderStages'][-1].__setitem__(1,1e10)),
        ('nonfinite-stage',lambda d:d['rows'][0]['renderStages'][1].__setitem__(1,math.nan)),
    ]:
        broken=copy.deepcopy(rpc);mutate(broken)
        try:analyze(broken,raw)
        except (AssertionError,KeyError):negative.append(name)
        else:raise AssertionError(name)
    keys=rows[0]['durationsMs'];tail=sorted(rows,key=lambda r:r['durationsMs']['total'])[-6:]
    record=dict(identity='n08-input-render-apply-stages-analysis/1',qualification='NOT_RUN',rows=rows,summary={k:stats([r['durationsMs'][k] for r in rows]) for k in keys},slowestSixIndices=[r['index'] for r in tail],slowestSixMeans={k:sum(r['durationsMs'][k] for r in tail)/6 for k in keys},negativeControls=negative,limits='Main-thread elapsed phases, not CPU self time. Includes GC/preemption within each span. Mark costs remain in all input/phase results. Complete original12 RPC controls are separately recorded.',hashes={str(p.resolve()):hashlib.sha256(p.read_bytes()).hexdigest() for p in [path,pathlib.Path(__file__),pathlib.Path(__file__).with_name('analyze_input_worker_support.py'),pathlib.Path('docs/development/contracts/N08-INPUT-RENDER-APPLY-STAGES.json')]})
    out=path.parent/'input-render-apply-stages-analysis.json';assert not out.exists();out.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8');print(json.dumps({k:v for k,v in record.items() if k not in ('rows','hashes')}))
