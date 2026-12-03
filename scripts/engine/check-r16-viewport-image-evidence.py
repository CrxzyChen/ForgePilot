"""Bind image-owner work reduction and original lifecycle budget verdicts."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

base=Path('artifacts/engine-functional/r16-viewport-image-evidence')
base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base)).resolve()
report={'identity':'r16-viewport-image-evidence/1','status':'FAIL','qualification':'NOT_RUN','cases':[],'hashes':{}}
def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def bind(p): report['hashes'][str(p)]=sha(p)
def closure(p):
    p=Path(p); data=read(p); bind(p)
    assert not data.get('changedInputs') and not data.get('skips')
    snapshots=data.get('sourceSnapshots',{})
    for name,h in data['hashes'].items():
        target=p.parent/snapshots[name] if name in snapshots else Path(name)
        assert sha(target)==h,str(target)
        bind(target)
    for name,h in data.get('artifactHashes',{}).items():
        assert sha(name)==h,name
        bind(name)
    return data

try:
    baseline=closure('artifacts/engine-functional/R16/viewport-image-owner/run-qNuahO/result.json')
    current=closure('artifacts/engine-functional/R16/viewport-image-owner/run-LSWo69/result.json')
    assert baseline['scope']=='BASELINE' and baseline['status']=='FAIL' and len(baseline['failures'])==1
    assert baseline['cases'][0]['status']=='PASS' and baseline['cases'][1]['status']=='FAIL'
    assert current['status']=='PASS' and len(current['cases'])==2 and not current['failures']
    assert [c['id'] for c in baseline['cases']]==[c['id'] for c in current['cases']]
    assert set(baseline['hashes'])==set(current['hashes'])
    changed=[p for p,h in baseline['hashes'].items() if current['hashes'][p]!=h]
    assert changed==['studio/electron/renderer/EngineViewport.tsx'],changed
    before=baseline['cases'][0]['details']; after=current['cases'][0]['details']
    assert before['versions']==after['versions']
    assert before['probe']['repeatedAssignments']==600 and not before['probe']['sameCallbackAcrossSnapshots']
    assert after['probe']['repeatedAssignments']==0 and after['probe']['sameCallbackAcrossSnapshots']
    for d in [before,after]:
        p=d['probe'];assert p['snapshots']==600 and p['dpi']==1.5 and p['decoders']==8
        assert p['functional']=='PASS' and p['pixel']==[0,0,255,255] and p['draws']==609
        assert d['retirement']=={'retired':8,'staleDraws':0}
    with Image.open(Path(before['receipt']).parent/'viewport.png') as a,Image.open(Path(after['receipt']).parent/'viewport.png') as b:
        assert a.size==b.size and a.convert('RGBA').tobytes()==b.convert('RGBA').tobytes()
    report['cases'].append({'id':'unchanged-probe-contract-and-real-functional-screenshot-work-reduction','status':'PASS','beforeBindings':600,'afterBindings':0,'sameDraws':609,'retiredDecoders':8})
    for run in ['run-UiqgQu','run-sIRMYY','run-B3Ru7k','run-ToYkF5','run-CIC9r3']:
        failed=closure(f'artifacts/engine-functional/R16/viewport-image-owner/{run}/result.json')
        assert failed['scope']=='BASELINE' and failed['status']=='FAIL' and len(failed['failures'])==2
    report['cases'].append({'id':'five-original-harness-failures-preserved-with-immutable-sources','status':'PASS'})
    public=closure('artifacts/engine-functional/R16/public-audio2-delivery/run-DwQq8j/result.json')
    assert public['status']=='PASS' and len(public['cases'])==6 and not public['failures']
    report['cases'].append({'id':'current-public-compiler-sdk-player-admission-six-cases','status':'PASS'})
    browser_path,audit_path=map(Path,sys.argv[1:3])
    browser=closure(browser_path); audit=closure(audit_path)
    assert browser['cases'][0]['status']=='PASS'
    assert audit['status']=='PASS' and len(audit['cases'])==7
    assert str(browser_path) in audit['hashes']
    budget=next(c['details'] for c in audit['cases'] if c['id']=='independent-original-first-warm-budget-verdict-preserved')
    assert browser['cases'][1]['status']==('PASS' if budget['memoryBudget']==budget['closeBudget']=='PASS' else 'FAIL')
    report['cases'].append({'id':'fresh-current-workbench-six-workloads-and-original-budget-verdict','status':'PASS','budgets':budget})
    report['scope']='Image callback allocation-class reduction with source/project/visibility/retry retirement. Same actual component600 snapshots, drawing, screenshot and eight decoder lifetimes. Fresh ordinary Workbench preserves original workload and all budget failures. Not an RSS improvement claim or full30-cycle/R16 qualification.'
    report['status']='PASS'
except Exception:
    report['error']=traceback.format_exc()
bind(__file__)
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'status':report['status'],'path':str(out/'result.json'),'cases':report['cases'],'error':report.get('error')}))
sys.exit(0 if report['status']=='PASS' else 1)
