"""Audit panel-only product diff, regression evidence and ordinary window journey."""
import hashlib,json,sys,tempfile
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]
bindings={}
def bind(p,h=None):
    p=ROOT/p
    with p.open('rb') as f:actual=hashlib.file_digest(f,'sha256').hexdigest()
    assert h is None or actual==h,str(p)
    bindings[str(p)]=actual
    return p
def read(p):return json.loads(bind(p).read_text(encoding='utf8'))
spec=read('docs/testing/R16-BOTTOM-PANEL-SUBSCRIPTION.json')
for p,s in spec['source'].items():bind(s['snapshot'],s['sha256'])
original=bind(spec['source']['studio/electron/renderer/Workbench.tsx']['snapshot']).read_text(encoding='utf8')
current=bind('studio/electron/renderer/Workbench.tsx').read_text(encoding='utf8')
current=current.replace('WorkbenchRuntimeView, WorkbenchRuntimePanelView, useWorkbenchRuntimeLifecycle','WorkbenchRuntimeView, useWorkbenchRuntimeLifecycle',1)
current=current.replace('<WorkbenchRuntimePanelView store={runtimeStore} panel={bottomPanel}>','<WorkbenchRuntimeView store={runtimeStore}>',1).replace('</WorkbenchRuntimePanelView>','</WorkbenchRuntimeView>',1)
assert current==original,'Unexpected Workbench markup change'
view_path='studio/electron/renderer/WorkbenchRuntimeView.tsx'
old_view=bind(spec['source'][view_path]['snapshot']).read_text(encoding='utf8')
new_view=bind(view_path).read_text(encoding='utf8')
assert new_view.count('\nexport function WorkbenchRuntimePanelView(')==1
preserved_view=new_view.split('\nexport function WorkbenchRuntimePanelView(')[0]
preserved_view=preserved_view.replace('useMemo, useSyncExternalStore','useSyncExternalStore',1)
preserved_view=preserved_view.replace("import { createWorkbenchPanelRuntimeSource, type WorkbenchPanelRuntime } from './workbench-panel-runtime-source.ts';\n",'',1)
assert preserved_view.rstrip()==old_view.rstrip(),'Original full runtime view changed'
bind('studio/electron/renderer/workbench-runtime-store.ts',spec['source']['studio/electron/renderer/workbench-runtime-store.ts']['sha256'])
baseline_path=Path('artifacts/engine-functional/R16/bottom-panel-subscription-baseline/run-nQdZta/result.json')
baseline=read(baseline_path)
assert baseline['status']=='FAIL' and [c['status'] for c in baseline['cases']]==['FAIL','PASS','PASS','PASS']
for p,h in baseline['hashes'].items():bind(baseline_path.parent/baseline['sourceSnapshots'][p],h)
paths={
 'targeted':'artifacts/engine-functional/R16/bottom-panel-subscription/run-mrEC87/result.json',
 'existing':'artifacts/engine-functional/R16/workbench-runtime-store/run-bSK0hn/result.json',
 'react':'artifacts/engine-functional/R16/bottom-panel-react/run-9USYrs/result.json',
 'workbench':sys.argv[1],
}
gates={}
for name,p in paths.items():
    g=read(p);assert g['status']=='PASS' and not g['changedInputs'] and not g['failures'] and not g['skips']
    assert all(c['status']=='PASS' for c in g['cases'])
    for f,h in (g['hashes']|g['artifactHashes']).items():bind(f,h)
    gates[name]=g
assert len(gates['targeted']['cases'])==5 and len(gates['existing']['cases'])==3
react=gates['react']['cases'][0]['details']
assert react['comparisons']==2466 and react['retired']
assert all(p['delta']=={'original':600,'candidate':0,'footer':600} for p in react['phases'][:4])
assert all(p['updates']==20 for p in react['phases'][4:])
r=read(gates['workbench']['cases'][1]['details']['receipt'])
assert r['status']=='PASS' and len(r['actions'])==20 and r['dpi']==2 and not r['errors'] and not r['gameplay']
assert r['p95UpperBoundMs']==sorted(a['upperBoundMs'] for a in r['actions'])[18]<=100
assert r['retiredAudio']=={'starts':32,'stops':32,'decodes':4,'contexts':[],'liveCursors':0}
assert [p['label'] for p in r['panelJourney']]==['控制台','问题','测试','调试','任务输出','性能','事件时间线','控制台']
assert all('paused · Tick '+str(p['tick']) in p['footer'] for p in r['panelJourney'])
assert 'Tick '+str(r['panelJourney'][5]['tick']) in r['panelJourney'][5]['text']
for p in [r['panelJourney'][5],r['panelJourney'][-1]]:
    capture=p['capture']
    with Image.open(bind(capture['png'])) as image:
        assert image.size==(capture['width'],capture['height'])
folder=Path(gates['workbench']['cases'][1]['details']['receipt']).parent
source=bind('scripts/engine/r16-studio-input-latency-probe.mjs').read_text(encoding='utf8')
journey=bind('scripts/engine/r16-bottom-panel-workbench-journey.mjs').read_text(encoding='utf8')
anchor="    phase = 'close'; await toolbar('停止');"
assert bind(folder/'probe.mjs').read_text(encoding='utf8')==source.replace(anchor,journey+'\n'+anchor)
memory=None
if len(sys.argv)>2:
    long=read(sys.argv[2]);assert len(long['cases'])==2 and long['cases'][0]['status']=='PASS' and not long['changedInputs'] and not long['skips']
    for p,h in (long['hashes']|long['artifactHashes']).items():bind(p,h)
    previous_long=read('artifacts/engine-functional/R16/ui-audio-workbench-lifecycle-repetition-1/run-a4xhvI/result.json')
    driver='scripts/engine/check-r16-ui-audio-workbench-lifecycle.ts'
    assert long['hashes'][driver]==previous_long['hashes'][driver]
    original_audit=read(sys.argv[3]);assert original_audit['status']=='PASS' and len(original_audit['cases'])==5
    for p,h in original_audit['hashes'].items():bind(p,h)
    raw=Path(long['cases'][0]['details']['receipt']).parent
    cycles=read(raw/'cycles.json');assert len(cycles)==30
    warm=cycles[0]['afterCloseTree']['rssBytes']
    growth=[(c['afterCloseTree']['rssBytes']-warm)/1048576 for c in cycles]
    memory_pass=all(g<=32 for g in growth);close_pass=all(c['closeMs']<=2000 for c in cycles)
    assert long['status']==('PASS' if memory_pass and close_pass else 'FAIL')
    memory={'gate':sys.argv[2],'originalAudit':sys.argv[3],'gateStatus':long['status'],'cycles':30,'frames':sum(c['completedFrames'] for c in cycles),'ticks':sum(c['committedTicks'] for c in cycles),'audioPairs':cycles[-1]['audioClosed']['stops'],'peakGrowthMiB':max(growth),'finalGrowthMiB':growth[-1],'over32MiBCycles':sum(g>32 for g in growth),'maximumCloseMs':max(c['closeMs'] for c in cycles),'memoryPass':memory_pass,'closePass':close_pass,'growthMiB':growth}
bind(__file__)
result={'identity':'r16-bottom-panel-evidence/1','status':'PASS','gates':paths,'baselineFailurePreserved':True,'workbenchMarkupUnchanged':True,'originalReactRendersPerInactivePanel':600,'candidateReactRendersPerInactivePanel':0,'footerTicksPerPanel':600,'reactVisibleComparisons':2466,'ordinaryDpr':2,'ordinaryInputActions':20,'ordinaryPanelSelections':8,'p95UpperBoundMs':r['p95UpperBoundMs'],'qualification':'NOT_RUN','limits':'Selective dock work reduction and current behavior only. Not evidence of RSS cause or budget pass. Original complete runtime,viewport,audio,status-bar subscriptions and JSX markup retained.','hashes':bindings}
result['currentOriginalLifecycle']=memory
out=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-bottom-panel-subscription'))/'result.json'
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':'PASS','path':str(out),'bindings':len(bindings),'p95':r['p95UpperBoundMs']}))
