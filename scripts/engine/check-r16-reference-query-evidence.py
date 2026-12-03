"""Verify lean reference query scope, real IPC and unchanged lifecycle budgets."""
import hashlib,json,sys,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-reference-query'))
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
    baseline='artifacts/engine-functional/R16/reference-query-baseline/run-ColDxu/result.json'
    old=gate(baseline,4,True)
    assert old['status']=='FAIL' and len(old['failures'])==1 and '30 !== 0' in old['cases'][0]['error']
    current='artifacts/engine-functional/R16/reference-query/run-Nuq1aM/result.json'
    g=gate(current,4);assert g['status']=='PASS'
    work=next(p for p in g['artifactHashes'] if p.endswith('observations.json'))
    assert read(work)['work']=={'queries':30,'snapshots':0}
    reuse='artifacts/engine-functional/R16/reference-reuse/run-hbO8Bv/result.json'
    assert gate(reuse,6)['status']=='PASS'
    electron='artifacts/engine-functional/R16/reference-query-electron/run-hTnR2T/result.json'
    e=gate(electron,1);assert e['status']=='PASS'
    raw=read(e['cases'][0]['details']['receipt'])
    assert raw['status']=='PASS' and len(raw['cases'])==4 and all(c['status']=='PASS' for c in raw['cases'])
    assert raw['cases'][0]['automaticQueries']>=1
    return {'baseline':baseline,'candidate':current,'originalRegression':reuse,'electron':electron,'registryCases':4,'originalCases':6,'realElectronChecks':4}

def scope():
    baseline='artifacts/engine-functional/R16/reference-query-baseline/run-ColDxu/result.json'
    old=read(baseline)
    changes={
      'studio/electron/contracts.ts':[
        ("import type { ProjectReferenceIndex } from '../workspace/studio-language-service.ts';\n",''),
        ("  workspaceProjectReferences: 'studio:workspace:project-references',\n",''),
        ('    projectReferences(): Promise<CommandResult<ProjectReferenceIndex>>;\n','')],
      'studio/electron/preload.ts':[("    projectReferences: () =>\n      invoke<import('../workspace/studio-language-service.ts').ProjectReferenceIndex>(\n        IPC_CHANNELS.workspaceProjectReferences,\n      ),\n",'')],
      'studio/electron/main.ts':[("  handle(IPC_CHANNELS.workspaceProjectReferences, () =>\n    requireWorkspace().projectReferences(),\n  );\n",'')],
      'studio/electron/renderer/Workbench.tsx':[
        ('.projectReferences()',".execute('project.references', {})"),
        ('        if (result.ok) setReferenceIndex(result.value);','        if (result.ok)\n          setReferenceIndex(result.value.data as ProjectReferenceIndex);')],
      'studio/workspace/studio-command-registry.ts':[
        ("  projectReferences(args: Record<string, unknown> = {}) {\n    return this.#languageService.references({\n      ...(args.id === undefined ? {} : { id: stringValue(args.id, 'id') }),\n      ...(args.path === undefined ? {} : { path: stringValue(args.path, 'path') }),\n    });\n  }\n\n",''),
        ('        data = this.projectReferences(args);',"        data = this.#languageService.references({\n          ...(args.id === undefined ? {} : { id: stringValue(args.id, 'id') }),\n          ...(args.path === undefined\n            ? {}\n            : { path: stringValue(args.path, 'path') }),\n        });")],
      'studio/workspace/studio-language-service.ts':[]
    }
    for p,replacements in changes.items():
        original=bind(Path(baseline).parent/old['sourceSnapshots'][p],old['hashes'][p]).read_text(encoding='utf8')
        current=bind(p).read_text(encoding='utf8')
        for new,previous in replacements:
            assert current.count(new)==1,(p,new)
            current=current.replace(new,previous,1)
        assert current==original,p
    return {'files':list(changes),'scope':'Exact normalized-source reversal to frozen baseline: only typed lean reference IPC and shared legacy query method. Language service and Workbench refresh dependency unchanged.'}

checks=[('baseline-behavior-and-production-IPC',construction),('exact-product-change-scope',scope)]
assert len(sys.argv)==3,'Pass current six and thirty cycle receipts'
checks += [(f'lifecycle-{n}',lambda p=p,n=n:lifecycle(p,n)) for p,n in zip(sys.argv[1:],[6,30])]
for name,fn in checks:
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})
bind(Path(__file__))
result={'identity':'r16-reference-query-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':bindings,'qualification':'NOT_RUN','limits':'Work reduction and integrity checks do not imply long RSS qualification. Every original close sample remains authoritative.'}
(OUT/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(result['status'],OUT/'result.json');sys.exit(0 if result['status']=='PASS' else 1)



