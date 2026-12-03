"""Audit projected diagnostic counts, retained details and current ordinary window."""
import hashlib,json,sys,tempfile
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]
bindings={}
def bind(p,h=None):
    p=ROOT/p
    with p.open('rb') as f:value=hashlib.file_digest(f,'sha256').hexdigest()
    assert h is None or h==value,str(p)
    bindings[str(p)]=value;return p
def read(p):return json.loads(bind(p).read_text(encoding='utf8'))
spec=read('docs/testing/R16-BOTTOM-PANEL-DIAGNOSTIC-COUNT.json')
for p,v in spec['source'].items():bind(v['snapshot'],v['sha256'])
workbench='studio/electron/renderer/Workbench.tsx'
old=bind(spec['source'][workbench]['snapshot']).read_text(encoding='utf8')
new=bind(workbench).read_text(encoding='utf8')
before='runtimeDiagnostics.length + (runtimeInputError ? 1 : 0)'
after='runtime.diagnosticCount + (runtimeInputError ? 1 : 0)'
assert old.count(before)==1 and new==old.replace(before,after),'Unexpected Workbench change'
view='studio/electron/renderer/WorkbenchRuntimeView.tsx';bind(view,spec['source'][view]['sha256'])
baseline_path=Path('artifacts/engine-functional/R16/bottom-panel-diagnostic-count-baseline/run-Vxsq4x/result.json')
baseline=read(baseline_path);assert baseline['status']=='FAIL' and [c['status'] for c in baseline['cases']]==['FAIL','FAIL','PASS']
for p,h in baseline['hashes'].items():bind(baseline_path.parent/baseline['sourceSnapshots'][p],h)
paths={
 'targeted':'artifacts/engine-functional/R16/bottom-panel-diagnostic-count/run-HkNhzN/result.json',
 'existingSelector':'artifacts/engine-functional/R16/bottom-panel-subscription/run-QSfZhZ/result.json',
 'existingStore':'artifacts/engine-functional/R16/workbench-runtime-store/run-pDYjin/result.json',
 'existingReact':'artifacts/engine-functional/R16/bottom-panel-react/run-KvlP6A/result.json',
 'react':'artifacts/engine-functional/R16/diagnostic-count-react/run-hpNkpC/result.json',
 'workbench':sys.argv[1],
}
gates={}
for name,p in paths.items():
    r=read(p);assert r['status']=='PASS' and not r['failures'] and not r['skips'] and not r['changedInputs']
    assert all(c['status']=='PASS' for c in r['cases'])
    for file,h in (r['hashes']|r['artifactHashes']).items():bind(file,h)
    gates[name]=r
assert [len(gates[k]['cases']) for k in ['targeted','existingSelector','existingStore']]==[3,5,3]
legacy=gates['existingReact']['cases'][0]['details'];assert legacy['comparisons']==2466 and legacy['retired']
react=gates['react']['cases'][0]['details'];assert react['comparisons']==3104 and react['retired']
assert len(react['rows'])==5 and all(r['delta']=={'before':600,'after':0,'footer':600} for r in react['rows'])
assert react['problemDetailUpdates']==30 and react['activePanelUpdates']==60 and react['latestVisibleTick']==3095
w=read(gates['workbench']['cases'][1]['details']['receipt']);assert w['status']=='PASS' and w['dpi']==2
assert len(w['actions'])==20 and not w['errors'] and not w['gameplay'] and len(w['panelJourney'])==8
assert w['p95UpperBoundMs']==sorted(a['upperBoundMs'] for a in w['actions'])[18]<=100
assert w['retiredAudio']=={'starts':32,'stops':32,'decodes':4,'contexts':[],'liveCursors':0}
count=w['diagnosticCountBinding'];assert count['otherProblems']>=0
assert count['runtimeCounts']==[len(p['runtimeDiagnostics']) for p in w['panelJourney']]
assert count['badges']==[count['otherProblems']+n for n in count['runtimeCounts']]
for p in w['panelJourney']:
    assert 'paused · Tick '+str(p['tick']) in p['footer']
    if 'capture' in p:
        c=p['capture']
        with Image.open(bind(c['png'])) as im:assert im.size==(c['width'],c['height'])
original=bind('scripts/engine/r16-studio-input-latency-probe.mjs').read_text(encoding='utf8')
capture='window.inputRuntimeTick=s.tick;';assert original.count(capture)==1
special=original.replace(capture,capture+'window.panelDiagnostics=s.diagnostics??[];')
anchor="    phase = 'close'; await toolbar('停止');";assert special.count(anchor)==1
journey=bind('scripts/engine/r16-diagnostic-count-workbench-journey.mjs').read_text(encoding='utf8')
folder=Path(gates['workbench']['cases'][1]['details']['receipt']).parent
assert bind(folder/'probe.mjs').read_text(encoding='utf8')==special.replace(anchor,journey+'\n'+anchor)
bind(__file__)
result={'identity':'r16-bottom-panel-diagnostic-count-evidence/1','status':'PASS','gates':paths,'baselineFailurePreserved':True,'onlyWorkbenchChange':'Existing badge reads derived count; original JSX unchanged','newCases':3,'existingSelectorCases':5,'existingStoreCases':3,'existingReactComparisons':2466,'newReactComparisons':3104,'hiddenDetailRendersAvoided':3000,'problemDetailUpdates':30,'activePanelUpdates':60,'ordinaryInputActions':20,'ordinaryPanelSelections':8,'p95UpperBoundMs':w['p95UpperBoundMs'],'ordinaryDiagnosticCountBinding':count,'productAdopted':True,'qualification':'NOT_RUN','limits':'Proof of selective observation and current behavior only. Latest original30cycle102.78125MiB failure predates this count refinement. No material total-allocation/RSS inference or another longrun for this projection-only change.','hashes':bindings}
out=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-bottom-panel-diagnostic-count'))/'result.json'
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':'PASS','path':str(out),'bindings':len(bindings),'p95':w['p95UpperBoundMs'],'countBinding':count}))
