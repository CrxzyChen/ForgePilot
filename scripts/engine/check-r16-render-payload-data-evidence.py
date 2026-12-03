"""Keep the failed ownership baseline and verify scoped current regression coverage."""
import hashlib,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-render-payload-data-ownership'))
bindings={}
def bind(p,h=None):
    p=ROOT/p
    with p.open('rb') as f:value=hashlib.file_digest(f,'sha256').hexdigest()
    assert h is None or h==value,str(p)
    bindings[str(p)]=value
    return p
def read(p):return json.loads(bind(p).read_text(encoding='utf8'))
def gate(p,expected,count):
    g=read(p);assert g['status']==expected and len(g['cases'])==count
    assert not g['changedInputs'] and not g['skips']
    for f,h in g['hashes'].items():
        if g['scope']=='BASELINE':bind(Path(p).parent/g['sourceSnapshots'][f],h)
        else:bind(f,h)
    for f,h in g['artifactHashes'].items():bind(f,h)
    return g
baseline_path='artifacts/engine-functional/R16/render-payload-data-ownership/run-VSYZC0/result.json'
current_path='artifacts/engine-functional/R16/render-payload-data-ownership/run-TBVjKu/result.json'
baseline=gate(baseline_path,'FAIL',6);current=gate(current_path,'PASS',6)
assert [c['id'] for c in baseline['cases']]==[c['id'] for c in current['cases']]
assert [c['status'] for c in baseline['cases']]==['FAIL']*3+['PASS']*3
assert all(c['status']=='PASS' for c in current['cases'])
assert current['cases'][0]['details']=={'copies':2,'getterReads':2,'priorStable':True}
assert current['cases'][1]['details']=={'reads':2,'nestedDetached':True}
assert current['cases'][2]['details']['variants']==3
assert current['cases'][3]['details']=={'reuses':1200,'traversals':0}
assert current['cases'][4]['details']['failedCopies']==2 and current['cases'][4]['details']['recovery']
assert current['cases'][5]['details']=={'length':3,'holes':3}
equivalence=read('artifacts/engine-functional/r16-render-payload-data-ownership/driver-equivalence.json')
assert equivalence['status']=='PASS'
bind(equivalence['before'],equivalence['beforeSha256']);bind(equivalence['after'],equivalence['afterSha256'])
driver_path=(ROOT/'scripts/engine/check-r16-render-payload-data-ownership.ts').resolve()
driver_hashes=[h for p,h in baseline['hashes'].items() if (ROOT/p).resolve()==driver_path]
assert driver_hashes==[equivalence['beforeSha256']]
spec=read('docs/testing/R16-RENDER-PAYLOAD-DATA-OWNERSHIP.json');bind(spec['snapshot'],spec['sha256'])
assert baseline['hashes']['studio/workspace/native-runtime-publication.ts']==spec['sha256']
prior=gate('artifacts/engine-functional/R16/render-payload-ownership/run-blaP6z/result.json','PASS',4)
assert prior['cases'][0]['details']['warmOwnKeyTraversals']==0 and prior['cases'][0]['details']['ticks']==600
controller=gate('artifacts/engine-functional/R15/studio-immutable-transport/run-UM7dqs/result.json','PASS',2)
assert controller['cases'][0]['details']=={'ticks':96,'materialChangeTick':90,'actors':32,'parts':128,'sharedControllers':98,'largeRenderClones':0,'originalWireExact':True,'ordinaryCopiesMutable':True,'resetReuseRefreshStop':True}
relay=gate('artifacts/engine-functional/R16/full-state-relay-electron/run-MNNsMh/result.json','PASS',2)
record=read(relay['cases'][1]['details']['receipt'])
assert record['status']=='PASS' and len(record['cases'])==17 and all(c['status']=='PASS' for c in record['cases'])
assert record['final']['listeners']==0 and relay['cases'][1]['details']['cases']==record['cases']
bind(__file__)
r={'identity':'r16-render-payload-data-evidence/1','status':'PASS','baseline':baseline_path,'baselineVerdicts':[c['status'] for c in baseline['cases']],'current':current_path,'newCases':6,'existingOwnerCases':4,'controllerCases':2,'actualControllerTicks':96,'actualControllerActors':32,'electronGateCases':2,'electronInternalCases':17,'constantTimeOwnedReuses':1200,'largeControllerClones':0,'qualification':'NOT_RUN','memoryEvidence':spec['currentMemoryEvidence'],'memoryApplicability':'Most recent original30cycle failure precedes this ownership correction. No new memory pass,measured allocation reduction or statistical RSS claim. Ordinary-data wire regressions pass; accessor/hidden-reference branch correctness fixed.','hashes':bindings}
(OUT/'result.json').write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':'PASS','path':str(OUT/'result.json'),'bindings':len(bindings),'baselineFailed':3,'newCases':6,'electronCases':17}))
