"""Current audio validation work and unchanged mixed lifecycle budget audit."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

base=Path('artifacts/engine-functional/r16-audio-validation-evidence');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base)).resolve()
report={'identity':'r16-audio-validation-evidence/1','status':'FAIL','qualification':'NOT_RUN','cases':[],'hashes':{}}
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def bind(p):report['hashes'][str(p)]=sha(p)
def closure(path):
    path=Path(path);d=read(path);bind(path)
    assert not d.get('changedInputs') and not d.get('skips')
    for p,h in d['hashes'].items():
        actual=path.parent/d['sourceSnapshots'][p] if p in d.get('sourceSnapshots',{}) else Path(p)
        assert sha(actual)==h,str(actual);bind(actual)
    for p,h in d.get('artifactHashes',{}).items():assert sha(p)==h,p;bind(p)
    return d
try:
    old=closure('artifacts/engine-functional/R16/audio-validation-allocation/run-dYJCv8/result.json')
    new=closure('artifacts/engine-functional/R16/audio-validation-allocation/run-aIB5CS/result.json')
    assert old['status']=='FAIL' and len(old['failures'])==1 and old['cases'][3]['status']=='FAIL'
    assert new['status']=='PASS' and len(new['cases'])==4 and not new['failures']
    assert [c['id'] for c in old['cases']]==[c['id'] for c in new['cases']]
    assert set(old['hashes'])==set(new['hashes'])
    assert [p for p,h in old['hashes'].items() if new['hashes'][p]!=h]==['studio/resource-validation/native-audio-delivery-v2.ts']
    for r in [old,new]:
        assert r['cases'][0]['details']=={'negatives':16,'getters':0}
        assert r['cases'][1]['details']=={'voices':32,'clips':4,'payloadNegatives':10,'failedResetPreservesSnapshot':True}
        seq=r['cases'][2]['details'];assert seq['unchangedTicks']==600 and seq['deltas']==60 and seq['resets']==7
    before=read(next(p for p in old['artifactHashes'] if p.endswith('validation-work.json')))
    after=read(next(p for p in new['artifactHashes'] if p.endswith('validation-work.json')))
    assert before=={'bulkDescriptorMaps':5395,'bulkPropertyDescriptors':20653,'unchangedTicks':600,'deltas':60,'resets':7}
    assert after=={**before,'bulkDescriptorMaps':0,'bulkPropertyDescriptors':0}
    report['cases'].append({'id':'same-test-contract-real-codec-workload-and-correctness-preserved','status':'PASS','before':before,'after':after})
    initial=closure('artifacts/engine-functional/R16/audio-validation-allocation/run-ns8MLi/result.json')
    intermediate=closure('artifacts/engine-functional/R16/audio-validation-allocation/run-6i9RcQ/result.json')
    assert len(initial['failures'])==2 and all('Invalid audio2 delivery: fields' in c['error'] for c in initial['failures'])
    assert len(intermediate['failures'])==1
    report['cases'].append({'id':'initial-exact-identity-fixture-failure-and-intermediate-baseline-retained','status':'PASS'})
    regressions=[('audio2-output','run-v4qbCL',11),('audio2-device','run-uGsr77',9),('studio-audio-host','run-3VvJ8j',9),('audio2-delivery','run-dpqJlA',8),('audio2-publication','run-GJ7whP',13),('audio2-catalog-identity','run-6NcbHb',2),('audio2-web-device','run-5l2ZvO',1),('public-audio2-delivery','run-twuF5G',6)]
    for task,run,count in regressions:
        r=closure(f'artifacts/engine-functional/R16/{task}/{run}/result.json')
        assert r['status']=='PASS' and len(r['cases'])==count and not r['failures']
    report['cases'].append({'id':'original-delivery-publication-output-device-host-web-and-public-admission','status':'PASS','cases':sum(c for _,_,c in regressions),'scopes':'Original reported scope only; injected cases and actual WebAudio are not acoustic/loopback or distinct-endpoint qualification.'})
    browser_path,audit_path=map(Path,sys.argv[1:3]);browser=closure(browser_path);audit=closure(audit_path)
    assert browser['cases'][0]['status']=='PASS' and audit['status']=='PASS' and len(audit['cases'])==7
    assert str(browser_path) in audit['hashes']
    budgets=next(c['details'] for c in audit['cases'] if c['id']=='independent-original-first-warm-budget-verdict-preserved')
    assert browser['cases'][1]['status']==('PASS' if budgets['memoryBudget']==budgets['closeBudget']=='PASS' else 'FAIL')
    report['cases'].append({'id':'current-source-six-original-workloads-and-budget-failure-preservation','status':'PASS','budgets':budgets})
    report['scope']='Bulk descriptor map allocation-class removal, not zero individual descriptor objects, RSS benefit or full30-cycle qualification. Exact validation, source/hash/membership/sequence, immutable copies, atomic failure and original regressions preserved. All failures remain explicit; no device-loopback or full R16 acceptance inferred.'
    report['status']='PASS'
except Exception:report['error']=traceback.format_exc()
bind(__file__)
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'status':report['status'],'path':str(out/'result.json'),'cases':report['cases'],'error':report.get('error')}))
sys.exit(0 if report['status']=='PASS' else 1)
