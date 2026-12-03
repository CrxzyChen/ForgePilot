"""Verify the owned runtime publication port and preserve actual Studio outcomes."""
import hashlib,json,sys,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-runtime-port'))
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
    bpath='artifacts/engine-functional/R16/runtime-port-baseline/run-JVXuIl/result.json'
    b=gate(bpath,1,True);assert b['status']=='FAIL' and 'undefined' in b['cases'][0]['error']
    interface=read(next(p for p in b['artifactHashes'] if Path(p).name=='interface.json'))
    assert interface['result']=={'open':'undefined','close':'undefined','legacy':'function'}
    owner_path='artifacts/engine-functional/R16/runtime-port-owner/run-BMJv9e/result.json'
    owner=gate(owner_path,4);assert owner['status']=='PASS' and owner['failures']==[]
    electron_path='artifacts/engine-functional/R16/runtime-port-electron/run-sIxaV3/result.json'
    electron=gate(electron_path,2);assert electron['status']=='PASS' and electron['failures']==[]
    raw=read(electron['cases'][1]['details']['receipt']);assert raw['status']=='PASS' and len(raw['cases'])==15 and all(c['status']=='PASS' for c in raw['cases'])
    assert raw['owner']=={'active':False}
    return {'baseline':bpath,'owner':owner_path,'electron':electron_path,'ownerCases':4,'electronCases':15,
       'scope':'Real production preload/broker/receiver, current native32actor full/binary delta, original error refresh, stop/reopen, cancellation, same-URL foreign window/subframe and wrong URL/root, navigation, workspace abort, consumer error, capacity overflow, stale-ID close.'}

def source_scope():
    spec=read('docs/testing/R16-RUNTIME-PUBLICATION-PORT.json')
    originals={p:bind(v['source'],v['sha256']).read_text(encoding='utf8') for p,v in spec['sources'].items()}
    current={p:bind(p).read_text(encoding='utf8') for p in originals}
    p='studio/electron/main.ts';s=current[p]
    s=s.replace("import { registerRuntimePublicationPort } from './runtime-publication-port.ts';\n",'',1)
    s=s.replace('let runtimePublicationPorts: ReturnType<typeof registerRuntimePublicationPort> | undefined;\n','',1)
    s=s.replace("  runtimePublicationPorts = registerRuntimePublicationPort(ipcMain, pathToFileURL(rendererEntry).href,\n    () => ({ sender: mainWindow?.webContents, root: projectManager.activeRoot ?? undefined, workspace: workspace ?? undefined }));\n",'',1)
    s=s.replace("      const delivery = packRuntimeControllerPublication(runtime);\n      mainWindow.webContents.send(IPC_CHANNELS.workspaceRuntimeState, delivery);\n      runtimePublicationPorts?.publish(delivery);", "      mainWindow.webContents.send(IPC_CHANNELS.workspaceRuntimeState, packRuntimeControllerPublication(runtime));",1)
    assert s==originals[p],p
    p='studio/electron/contracts.ts';s=current[p]
    for name,suffix in [('Open','open'),('Close','close'),('Ready','ready'),('Closed','closed')]:s=s.replace(f"  workspaceRuntimePort{name}: 'studio:workspace:runtime-port-{suffix}',\n",'',1)
    s=s.replace('    openRuntimePublicationPort(id: string, projectRoot: string): Promise<CommandResult<void>>;\n','',1).replace('    closeRuntimePublicationPort(id: string): Promise<CommandResult<void>>;\n','',1)
    assert s==originals[p],p
    p='studio/electron/preload.ts';s=current[p]
    start=s.index('const runtimePorts = new Set<string>();');end=s.index('const api: StudioDesktopApi',start);s=s[:start]+s[end:]
    start=s.index('    openRuntimePublicationPort: async');end=s.index('    onExternalChange:',start);s=s[:start]+s[end:]
    assert s==originals[p],p
    p='studio/electron/renderer/Workbench.tsx';s=current[p]
    s=s.replace("import { subscribeWorkbenchRuntimePort } from './runtime-publication-port.ts';", "import { subscribeRuntimePublications } from '../../workspace/runtime-publication-subscription.ts';",1)
    marker='  useEffect(\n    () =>\n      subscribeRuntimePublications('
    old=originals[p][originals[p].index(marker):];old=old[:old.index('\n  );')+len('\n  );')]
    marker='  useEffect(\n    () =>\n      subscribeWorkbenchRuntimePort('
    start=s.index(marker);end=s.index('\n  );',start)+len('\n  );');s=s[:start]+old+s[end:]
    assert s==originals[p],p
    prior=read('artifacts/engine-functional/R16/studio-retained-owners-cycles-6/run-3ZBq8Z/result.json')
    unchanged=['studio/workspace/runtime-publication-subscription.ts','studio/workspace/native-runtime-publication.ts','studio/workspace/native-runtime-controller-transport.ts']
    for p in unchanged:
        key=next(k for k in prior['hashes'] if k.replace('\\','/').endswith(p));bind(p,prior['hashes'][key])
    return {'unchanged':unchanged,'scope':'Exact four-file reversal outside the new port modules; ordinary legacy APIs, UI paint ACK and original decoder/subscription byte-identical.'}

def regression():
    paths=['artifacts/engine-functional/R15/studio-controller-wire-delivery/run-MFQc3I/result.json','artifacts/engine-functional/R16/workbench-runtime-store/run-VWDgVy/result.json']
    for p,n in zip(paths,[2,3]):assert gate(p,n)['status']=='PASS'
    refresh=['artifacts/r10-publication-refresh-ownership-v1/run-yoedri/result.json','artifacts/r10-publication-refresh-ownership-v2/run-WASlyk/result.json']
    for p,requests in zip(refresh,[3,4]):
        g=read(p);assert g['status']=='PASS' and len(g['rows'])==3
        for f,h in g['hashes'].items():bind(f,h)
        for i,row in enumerate(g['rows']):assert row=={'repetition':i,'refreshRequests':requests,'published':3,'removed':1}
    return {'controller':paths[0],'runtimeStore':paths[1],'refresh':refresh,'scope':'Original96ticks32actors/128parts and17negative candidates plus original refresh liveness/ownership and3store cases.'}

def workbench_tick():
    path='artifacts/engine-functional/R16/runtime-port-workbench-tick/run-IJ98J3/result.json'
    g=gate(path,1);assert g['status']=='PASS' and g['failures']==[]
    details=g['cases'][0]['details'];manifest=read(details['specialization'])
    before=bind(manifest['original'],manifest['originalSha256']).read_text(encoding='utf8')
    after=bind(manifest['candidate'],manifest['candidateSha256']).read_text(encoding='utf8')
    assert manifest['productChange']==False and len(manifest['edits'])==7
    for edit in manifest['edits']:
        assert before.count(edit['before'])==1
        before=before.replace(edit['before'],edit['after'],1)
    assert before==after and 'for(let cycle=0;cycle<1;cycle++){' in after
    folder=Path(details['output']);raw=read(folder/'workbench-result.json')
    assert raw['status']=='PASS' and raw['cycles']==1 and raw['errors']==[]
    rows=read(folder/'cycles.json');assert len(rows)==1
    row=rows[0];frames=row['frames'];assert len(frames)==120 and len({f['captureSha256'] for f in frames})==120
    ticks=[f['displayedTick'] for f in frames];assert all(type(t)==int for t in ticks) and all(b>a for a,b in zip(ticks,ticks[1:]))
    paused=read(folder/'paused-workbench-tick.json');assert paused=={'displayedTick':row['lastTick'],'authoritativeTick':row['lastTick']}
    assert row['committedTicks']>=120 and row['audioClosed']['starts']==row['audioClosed']['stops']==32 and row['audioClosed']['contexts']==[]
    return {'receipt':path,'frames':120,'firstDisplayedTick':ticks[0],'lastDisplayedTick':ticks[-1],'paused':paused,'scope':'One-cycle real ordinary Workbench DOM subscription verification; no pixel or RSS qualification.'}

checks=[('baseline-and-owned-real-port-construction',construction),('exact-integration-scope-and-original-consumer',source_scope),('original-regressions',regression),('ordinary-workbench-DOM-tick',workbench_tick)]
checks += [(f'lifecycle-{n}',lambda p=p,n=n:lifecycle(p,n)) for p,n in zip(sys.argv[1:],[6,30])]
for name,fn in checks:
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})
bind(Path(__file__))
report={'identity':'r16-runtime-port-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':bindings,'qualification':'NOT_RUN','limits':'Implementation/behavior and actual lifecycle evidence; audit PASS is not a memory qualification. Legacy observation delivery still runs separately.'}
(OUT/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(report['status'],OUT/'result.json');sys.exit(0 if report['status']=='PASS' else 1)
