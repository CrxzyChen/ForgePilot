"""Seal the experiment, failures and current baseline before production changes."""
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
previous=base/'publication-native-progress-8ej441w7/result.json'
receipt=read(bind(base/'publication-native-final-verification.json'));bind(previous,receipt['hashes'][str(previous)]);bound(previous)
spec=bound(base/'pending-input-final-candidate-x1kg8zwm/candidate.json')
before=read(root/'docs/development/contracts/N08-PENDING-INPUT-CUTOVER.json')['sources']
for row in before:bind(row['path'],row['sha256']);bind(row['snapshot'],row['sha256'])
for row in spec['sources']+spec['baselineWithLifecycleFix']:bind(row['candidate'],row['sha256'])
gates=[]
expected=[('pending-input-cutover-unit/run-gV1exS',4,0),('pending-input-cutover-gpu/run-FlDY9q',1,0),('pending-input-cutover-lifecycle/run-KqPTwC',0,1),('pending-input-idle-device/run-9v49rZ',1,0),('pending-input-ordinary/run-b0i3aN',1,0),('input-publication-gate/run-R9x5uC',1,0),('pending-input-ordinary/run-Ny6rIr',1,0),('pending-input-scope/run-ceJfsS',0,2),('pending-input-scope-checked/run-KftzcN',0,2),('pending-input-scope-paired/run-6wdWNI',0,4),('pending-input-scope-diagnostic-checked/run-Xf36xX',2,2),('pending-input-scope-dispose-fixed/run-ohFx5o',2,2),('pending-input-scope-resource-fixed/run-teF0KX',4,0)]
for name,passed,failed in expected:
    path=root/'artifacts/engine-functional/N08'/name/'result.json';r=bound(path)
    assert sum(c['status']=='PASS' for c in r['cases'])==passed and len(r['failures'])==failed and not r['skips'] and not r['changedInputs']
    gates.append(dict(path=str(path),passed=passed,failed=failed,status=r['status']))
ordinary=[]
for name in ['input-capture-page-prepared-gEeYQE/capture-FFoNLu','input-capture-page-prepared-ndsbV5/capture-yUdmtq','input-capture-page-prepared-gEeYQE/capture-0BvLAw']:
    folder=base/name;r=bound(folder/'result.json');pixel=bound(folder/'input-latency-analysis.json');admission=bound(folder/'input-publication-gate-analysis.json')
    assert r['status']=='PASS' and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[]) and r['exit']==dict(code=0,signal=None) and not r.get('forcedCleanup')
    assert r['webglContext']['preserveDrawingBuffer'] and not r['webglContext']['desynchronized']
    assert len(pixel['negativeControls'])==5 and len(admission['negativeControls'])==8 and pixel['budget']=='PASS'
    ordinary.append(dict(raw=str(folder/'result.json'),p95Ms=r['inputSummary']['p95UpperBoundMs'],maxMs=r['inputSummary']['maxUpperBoundMs'],cutovers=len(r.get('pendingInputCutovers',[])),commits=r['measurement']['commits']))
assert all(ordinary[i]['p95Ms']<=ordinary[1]['p95Ms']-5 and ordinary[i]['p95Ms']<=100 and ordinary[i]['cutovers']>0 for i in [0,2])
for suffix in ['CUTOVER','IDLE-DEVICE','ORDINARY','SCOPE','SCOPE-CHECKED','SCOPE-PAIRED','SCOPE-DIAGNOSTIC','SCOPE-DIAGNOSTIC-CHECKED','DISPOSE-PROGRAM','SCOPE-RESOURCE-RELOAD']:
    path=root/'docs/development/contracts'/('N08-PENDING-INPUT-'+suffix+'.json')
    c=bound(path)
    for row in c.get('sources',[]):bind(row['path'],row['sha256'])
    for row in c.get('testSources',[]):bind(row['path'],row['sha256'])
for path in (root/'scripts/engine-product').glob('*pending-input*'):bind(path)
for path in base.glob('pending-input-*.log'):
    if 'record' not in path.name:bind(path)
bind(base/'pending-input-prepromotion-record.log')
for name in ['pending-input-types-BrkGpa','pending-input-types-tjR6rU']:
    r=bound(base/name/'result.json');assert r['status']=='PASS' and not r['diagnostics']
type_row=read(base/'pending-input-final-types.log');r=bound(type_row['path']);assert r['status']=='PASS' and not r['diagnostics']
bind(__file__)
result=dict(identity='n08-pending-input-prepromotion/1',status='CANDIDATE_REPEAT_AND_LIFECYCLE_VALIDATED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),productionChanged=False,before=before,candidate=spec,ordinary=ordinary,gates=gates,
    failuresPreserved=['Initial source derivation failed before writing product files (empty candidate-d367y_wk).','Combined 5200ms idle plus artificial3pollpending fixture exceeded existing pending bounds; separate nonforcing idle/device case passes.','Initial type helper unboundmethodlint and observedbuilder needlessescapes lint retained; separate corrected helper variants lint clean.','Scope fixture mismatched controller session, invalid secondcolon in semantic session, nested Windows path escaping, and stale same-session probe across identityreset were corrected in separate scripts.','Both baseline/candidate project switch failed GL1282 at useProgram; unbind before disposal removes this and exposes identical-path OBJ target missing; addingprojectRoot target dependency makes four actual cases pass.','Diagnostic helper first build anchor matched twice; failed preflight retained.','Intermediate lifecycle candidate had doubledCR lineendings; final candidate preserves original byte lineendings, no intermediate source promoted.'],
    limitations=['Single machine/mixed/DPI1, input-to-composedPNG receipt upperbound includesobserver; no physicalscanout qualification.','Final production ordinary build and checks pending.','60minute/fullframe/allhosts/multidevice qualification NOT_RUN.'],hashes=hashes)
out=base/'pending-input-prepromotion.json'
with out.open('x',encoding='utf-8') as stream:json.dump(result,stream,ensure_ascii=False,indent=2);stream.write('\n')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=result['status'])))
