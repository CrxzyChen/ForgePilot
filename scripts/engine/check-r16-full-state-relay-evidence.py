"""Verify full legacy callback relay while preserving original lifecycle failures."""
import hashlib,json,sys,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-full-state-relay'))
bindings={};cases=[]
def bind(path,expected=None):
    p=ROOT/path
    with p.open('rb') as f:sha=hashlib.file_digest(f,'sha256').hexdigest()
    assert expected is None or sha==expected,str(p)
    bindings[str(p)]=sha
    return p

def read(path):return json.loads(bind(path).read_text(encoding='utf8'))

def gate(path,count,historical=False):
    g=read(path);assert len(g['cases'])==count and g['changedInputs']==g['skips']==[]
    assert g['failures']==[c for c in g['cases'] if c['status']=='FAIL']
    for p,sha in g['hashes'].items():bind(Path(path).parent/g['sourceSnapshots'][p] if historical else p,sha)
    for p,sha in g['artifactHashes'].items():bind(p,sha)
    return g

def lifecycle(path,count):
    g=gate(path,2);assert g['cases'][0]['status']=='PASS'
    folder=Path(g['cases'][0]['details']['receipt']).parent
    rows=read(folder/'cycles.json');budget=read(folder/'cycle-budgets.json')
    assert len(rows)==count and budget['postCycleGrowthBudgetMiB']==32 and budget['closeBudgetMs']==2000
    warm=rows[0]['afterCloseTree'];growth=[]
    for i,r in enumerate(rows):
        assert r['cycle']==i and r['completedFrames']==len(r['frames'])==120
        assert len({f['captureSha256'] for f in r['frames']})==120
        assert r['committedTicks']==r['lastTick']-r['firstTick']>=120
        assert r['audioClosed']['starts']==r['audioClosed']['stops']==(i+1)*32
        assert r['audioClosed']['contexts']==[] and r['audioClosed']['liveCursors']==0
        tree=r['afterCloseTree'];assert tree['status']=='MEASURED'
        assert (tree['rootPid'],tree['rootBirth'])==(warm['rootPid'],warm['rootBirth'])
        assert tree['rssBytes']==sum(p['rssBytes'] for p in tree['processes'])
        growth.append((tree['rssBytes']-warm['rssBytes'])/1048576)
        assert budget['measurements'][i]['growthMiB']==growth[-1] and budget['measurements'][i]['closeMs']==r['closeMs']
    passed=max(growth)<=32 and max(r['closeMs'] for r in rows)<=2000
    assert (g['status']=='PASS')==passed
    def roles(row):
        labels={p['pid']:p for p in row['afterClose']};totals={}
        for p in row['afterCloseTree']['processes']:
            label=labels.get(p['pid'])
            if label:
                assert abs(int(p['birthFileTime100ns'])/10000-11644473600000-label['creationTime'])<2
                name=label['type']+(':'+label['serviceName'] if label.get('serviceName') else '')
            else:name=p['name']
            totals[name]=totals.get(name,0)+p['rssBytes']
        assert sum(totals.values())==row['afterCloseTree']['rssBytes']
        return totals
    peak=growth.index(max(growth));base=roles(rows[0]);maximum=roles(rows[peak]);final=roles(rows[-1])
    delta=lambda values:{k:(values.get(k,0)-base.get(k,0))/1048576 for k in sorted(set(values)|set(base))}
    return {'receipt':path,'status':g['status'],'cycles':count,'frames':sum(r['completedFrames'] for r in rows),'ticks':sum(r['committedTicks'] for r in rows),'audioPairs':count*32,'maxGrowthMiB':max(growth),'finalGrowthMiB':growth[-1],'peakCycle':peak+1,'peakRoleGrowthMiB':delta(maximum),'finalRoleGrowthMiB':delta(final),'firstOverBudgetCycle':next((i+1 for i,v in enumerate(growth) if v>32),None),'maxCloseMs':max(r['closeMs'] for r in rows),'qualification':'NOT_RUN'}




def construction():
    path='artifacts/engine-functional/R16/full-state-relay-baseline/run-kZs0BQ/result.json'
    b=gate(path,1,True);assert b['status']=='FAIL' and 'FULL_STATE_RELAY_MISSING' in b['cases'][0]['error']
    bad_path='artifacts/engine-functional/R16/full-state-relay-baseline/run-ISBcGZ/result.json'
    bad=gate(bad_path,1,True);assert bad['status']=='FAIL' and 'renderSnapshot: undefined' in bad['cases'][0]['error']
    owner_path='artifacts/engine-functional/R16/full-state-relay-owner/run-edqq3n/result.json'
    owner=gate(owner_path,3);assert owner['status']=='PASS' and owner['failures']==[]
    electron_path='artifacts/engine-functional/R16/full-state-relay-electron/run-sS6W4l/result.json'
    e=gate(electron_path,2);assert e['status']=='PASS' and e['failures']==[]
    raw=read(e['cases'][1]['details']['receipt']);assert raw['status']=='PASS' and len(raw['cases'])==17 and all(c['status']=='PASS' for c in raw['cases']) and raw['final']['listeners']==0
    return {'baseline':path,'initialBaselineToolFailure':bad_path,'owner':owner_path,'electron':electron_path,'ownerCases':3,'electronCases':17}

def scope():
    spec=read('docs/testing/R16-FULL-STATE-RELAY.json')
    original=bind(spec['original']['source'],spec['original']['sha256']).read_text(encoding='utf8')
    current=bind('studio/electron/preload.ts').read_text(encoding='utf8')
    current=current.replace("import { subscribeFullRuntimeState } from './full-state-relay.ts';\n",'',1)
    current=current.replace(') => subscribeFullRuntimeState(listener, publish =>\n      subscribeRuntimePublications(',') =>\n      subscribeRuntimePublications(',1)
    current=current.replace('        publish,\n      ),\n    ),\n    onRuntimePublication:', '        listener,\n      ),\n    onRuntimePublication:',1)
    assert current==original
    previous=read('artifacts/engine-functional/R16/studio-retained-owners-cycles-6/run-xGEQuX/result.json')
    unchanged=['studio/workspace/runtime-publication-subscription.ts','studio/workspace/native-runtime-publication.ts','studio/workspace/native-runtime-controller-transport.ts']
    for p in unchanged:
        key=next(k for k in previous['hashes'] if k.replace('\\','/').endswith(p));bind(p,previous['hashes'][key])
    return {'scope':'Normalized-source exact single API wrapper reversal; original subscribe/decoder files byte-identical; legacy publication API and ordinary dedicated Workbench port untouched.','unchanged':unchanged}

def failures():
    saved=read('artifacts/engine-functional/r16-full-state-relay/failed-aXVE6k-sources/index.json')
    preserved=[]
    for run,fragment,probe in [('aXVE6k','TIMEOUT:FULL_STATE_RELAY_ACK',None),('Qfhiqt','FULL_STATE_RELAY_HANDOFF','artifacts/engine-functional/r16-full-state-relay/failed-Qfhiqt-probe.mjs'),('9FVgGc','could not be cloned','artifacts/engine-functional/r16-full-state-relay/failed-9FVgGc-probe.mjs')]:
        path=f'artifacts/engine-functional/R16/full-state-relay-electron/run-{run}/result.json';g=read(path)
        assert g['status']=='FAIL' and len(g['failures'])==1 and fragment in g['cases'][1]['error']
        for p,h in g['artifactHashes'].items():bind(p,h)
        for p,h in g['hashes'].items():
            normalized=str(Path(p)).replace('\\','/')
            known=next((v for k,v in saved.items() if normalized.endswith(k) and v['sha256']==h),None)
            if known:bind(known['source'],h)
            elif probe and normalized.endswith('scripts/engine/r16-full-state-relay-probe.mjs'):bind(probe,h)
            else:bind(p,h)
        preserved.append(path)
    return {'receipts':preserved,'causes':['Serialized microtask error was reported as Script error; fixed explicit ErrorEvent keeps failure code.','Foreign-frame test invoked postMessage from top realm; corrected to execute in actual iframe.','Test returned an assigned function through executeJavaScript; changed statement result to undefined.']}

def regression():
    port='artifacts/engine-functional/R16/runtime-port-electron/run-4FzUAG/result.json';e=gate(port,2);assert e['status']=='PASS'
    r=read(e['cases'][1]['details']['receipt']);assert len(r['cases'])==15 and all(c['status']=='PASS' for c in r['cases'])
    store='artifacts/engine-functional/R16/workbench-runtime-store/run-octx1v/result.json';assert gate(store,3)['status']=='PASS'
    refresh=['artifacts/r10-publication-refresh-ownership-v1/run-vBApfp/result.json','artifacts/r10-publication-refresh-ownership-v2/run-QPWVKY/result.json']
    for p,n in zip(refresh,[3,4]):
        g=read(p);assert g['status']=='PASS' and len(g['rows'])==3
        for f,h in g['hashes'].items():bind(f,h)
        for i,row in enumerate(g['rows']):assert row=={'repetition':i,'refreshRequests':n,'published':3,'removed':1}
    return {'ordinaryPort':port,'runtimeStore':store,'refresh':refresh}

checks=[('baseline-and-real-full-state-lifetimes',construction),('only-callback-transport-changes',scope),('preserved-failures-with-source-bindings',failures),('original-regressions',regression)]
checks += [(f'lifecycle-{n}',lambda p=p,n=n:lifecycle(p,n)) for p,n in zip(sys.argv[1:],[6,30])]
for name,fn in checks:
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})
bind(Path(__file__))
result={'identity':'r16-full-state-relay-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':bindings,'qualification':'NOT_RUN','limits':'Full states and original measurement subscription remain; passing component/audit does not imply long RSS qualification.'}
(OUT/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(result['status'],OUT/'result.json');sys.exit(0 if result['status']=='PASS' else 1)
