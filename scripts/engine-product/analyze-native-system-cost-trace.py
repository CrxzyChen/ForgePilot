"""Existing native system-cost reports joined to actual input/commit identity."""
import copy,hashlib,importlib.util,json,math,sys
from pathlib import Path
spec=importlib.util.spec_from_file_location('roundtrip',Path(__file__).with_name('analyze-native-roundtrip-trace.py'));rt=importlib.util.module_from_spec(spec);spec.loader.exec_module(rt)

def analyze(raw,trace,ledger):
    hosts=rt.host.analyze(raw,trace);rows=[];identities=set()
    for h in hosts:
        e=rt.host.unique([e for e in trace['rows'] if e.get('worker') and e['owner']==h['owner'] and e['id']==h['request']])
        w=e['worker'];assert w['tick']==h['tick'] and e['tick']==h['committedTick']
        cost=w['systemCost'];assert cost['format']=='native-system-cost/1' and cost['complete'] and cost['dropped_records']==0
        assert cost['max_records']==256 and cost['max_returned_bytes']==524288 and 0<len(cost['records'])<=256
        grouped={};calls=0
        for r in cost['records']:
            assert r['tick']==h['tick'] and r['call_succeeded']
            assert math.isfinite(r['elapsed_ms']) and r['elapsed_ms']>=0 and isinstance(r['callback_calls'],int) and r['callback_calls']>=0
            key=json.dumps([r['system_id'],r['module_id'],r['source'],r['phase']],separators=(',',':'))
            assert key not in grouped, 'DUPLICATE_SYSTEM_PHASE'
            identities.add(key);grouped[key]=r['elapsed_ms'];calls+=r['callback_calls']
        tick=rt.host.unique([r for r in ledger['commits'] if r['tick']==h['committedTick']]);total=sum(grouped.values())
        rows.append(dict(index=h['index'],tick=h['tick'],committedTick=h['committedTick'],request=h['request'],systems=grouped,callbackCalls=calls,systemMs=total,simulationMs=tick['simulationMs'],simulationResidualMs=tick['simulationMs']-total))
    return rows,sorted(identities)

if __name__=='__main__':
    p=Path(sys.argv[1]).resolve();tp=p.parent/'host-input-trace.json';lp=p.parent/'ledger.json';raw=json.loads(p.read_text(encoding='utf-8'));trace=json.loads(tp.read_text(encoding='utf-8'));ledger=json.loads(lp.read_text(encoding='utf-8'))['report'];rows,identities=analyze(raw,trace,ledger);controls=[]
    def reject(name,fn):
        t=copy.deepcopy(trace);w=next(e['worker'] for e in t['rows'] if e.get('worker'));fn(w['systemCost'])
        try:analyze(raw,t,ledger)
        except (AssertionError,KeyError):controls.append(dict(name=name,status='REJECTED'))
        else:raise AssertionError('NEGATIVE_ACCEPTED:'+name)
    reject('omitted',lambda c:c.update(dropped_records=1))
    reject('incomplete',lambda c:c.update(complete=False))
    reject('wrong-tick',lambda c:c['records'][0].update(tick=-1))
    reject('callback-failed',lambda c:c['records'][0].update(call_succeeded=False))
    reject('negative-cost',lambda c:c['records'][0].update(elapsed_ms=-1))
    reject('duplicate-system-phase',lambda c:c['records'].append(c['records'][0]))
    result=dict(identity='n08-native-system-cost-analysis/1',status='PASS',qualification='NOT_RUN',inputs=120,raw=str(p),systems=[dict(identity=json.loads(k),timingMs=rt.host.stats([r['systems'].get(k,0) for r in rows])) for k in identities],summary={k:rt.host.stats([r[k] for r in rows]) for k in ['callbackCalls','systemMs','simulationMs','simulationResidualMs']},negativeResidualRows=[r['index'] for r in rows if r['simulationResidualMs']<0],rows=rows,negativeControls=controls,limits=['Opt-in system-cost instrumentation enabled through ordinary public entry, including resource observation; not an ordinary-production timing claim','System-cost wall intervals cover callbacks and invocation setup; simulation residual includes other framework work and observer overhead','Signed residuals retained; no GPU/physical input qualification'],hashes={str(f):hashlib.sha256(f.read_bytes()).hexdigest() for f in [p,tp,lp,Path(__file__).resolve(),Path(rt.__file__),Path(rt.host.__file__)]})
    out=p.parent/'native-system-cost-analysis.json';out.write_text(json.dumps(result,indent=2),encoding='utf-8');print(json.dumps({k:v for k,v in result.items() if k not in ['rows','hashes']}))
