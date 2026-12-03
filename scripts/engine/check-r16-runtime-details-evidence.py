"""Check frozen extraction, exact markup/pixels, workload, and retained failures."""
import hashlib,json,sys,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-runtime-details'))
bindings={};cases=[]
def bind(path,sha=None):
    p=ROOT/path
    with p.open('rb') as f: actual=hashlib.file_digest(f,'sha256').hexdigest()
    assert sha is None or sha==actual,str(p)
    bindings[str(p)]=actual
    return p
def read(path):return json.loads(bind(path).read_text(encoding='utf8'))
def gate(path,historical=False):
    g=read(path)
    assert g['changedInputs']==g['skips']==[]
    assert g['failures']==[c for c in g['cases'] if c['status']=='FAIL']
    for p,sha in g['hashes'].items():bind(Path(path).parent/g['sourceSnapshots'][p] if historical else p,sha)
    for p,sha in g['artifactHashes'].items():bind(p,sha)
    return g
def components():
    b=gate(sys.argv[1],True);c=gate(sys.argv[2])
    assert [v['status'] for v in b['cases']]==['PASS','FAIL']
    assert [v['status'] for v in c['cases']]==['PASS','PASS']
    br=b['cases'][0]['details']['result'];cr=c['cases'][0]['details']['result']
    assert br['empty']==dict(updates=600,slices=1200,filters=0,sameNodes=True)
    assert br['populated']==dict(updates=600,slices=1800,filters=1200,sameNodes=True)
    for key in ['empty','populated']:assert cr[key]==dict(updates=600,slices=0,filters=0,sameNodes=True)
    assert br['changes']==cr['changes'] and len(cr['changes'])==6 and all(x['pass'] for x in cr['changes'])
    assert br['captures']==cr['captures'] and len(cr['captures'])==2
    assert br['disabled']==cr['disabled']==True
    for raw in [br,cr]:assert raw['retirement']==dict(empty=True,restored=True)
    pairs=[]
    for bp,cp in zip(br['pixels'],cr['pixels'],strict=True):
        assert bp==cp,'Markup, layout, or DPR changed'
        left=bind(Path(b['cases'][0]['details']['output'])/bp['file'])
        right=bind(Path(c['cases'][0]['details']['output'])/cp['file'])
        assert left.read_bytes()==right.read_bytes(),'Pixel difference'
        pairs.append({'dpr':bp['dpr'],'sha256':bindings[str(left)]})
    assert [p['dpr'] for p in pairs]==[1,1.5,2]
    return {'baseline':sys.argv[1],'candidate':sys.argv[2],'empty':{'before':br['empty'],'after':cr['empty']},'populated':{'before':br['populated'],'after':cr['populated']},'pixelPairs':pairs,'captureEvents':cr['captures']}
def source_equivalence():
    spec=read('docs/testing/R16-RUNTIME-DETAILS-REUSE.json')
    original=bind(spec['source'],spec['sha256']).read_text(encoding='utf8')
    candidate=bind('studio/electron/renderer/Workbench.tsx').read_text(encoding='utf8')
    component=bind('studio/electron/renderer/WorkbenchRuntimeDetails.tsx').read_text(encoding='utf8')
    branch=original.index("if (activeTab?.kind === 'game')")
    fs=original.index('      const observationErrors =',branch);fe=original.index('      return (',fs)
    os=original.index('            {observation ? (',branch);oe=original.index('\n          </section>',os)
    ds=original.index('          {runtime.pausedAt && (',oe);de=original.index('\n        </div>\n      );',ds)
    assert original[fs:fe] in component
    assert original[os:oe].replace('assetPreviews[observation.frameArtifact.path]','preview') in component
    assert original[ds:de].replace('runtime.pausedAt','pausedAt').replace('runtime.watches','watches').replace('runtime.systemTrace','systemTrace') in component
    expected=original[:ds]+'''          <WorkbenchRuntimeDebug pausedAt={runtime.pausedAt}
            watches={runtime.watches} systemTrace={runtime.systemTrace} />'''+original[de:]
    expected=expected[:os]+'''            <WorkbenchObservationDetails observation={observation}
              preview={observation ? assetPreviews[observation.frameArtifact.path] : undefined} />'''+expected[oe:]
    expected=expected[:fs]+expected[fe:]
    expected="import { WorkbenchObservationDetails, WorkbenchRuntimeDebug } from './WorkbenchRuntimeDetails.tsx';\n"+expected
    assert candidate==expected,'Changes beyond the bounded extraction'
    return {'scope':'Exact full Workbench reversal; capture/viewport/input/summary remain unchanged. Original detail expressions preserved with explicit prop substitution. No custom comparator.'}
def lifecycle(path,count):
    g=gate(path);assert len(g['cases'])==2 and g['cases'][0]['status']=='PASS'
    folder=Path(g['cases'][0]['details']['receipt']).parent
    rows=read(folder/'cycles.json');budget=read(folder/'cycle-budgets.json')
    assert len(rows)==count and budget['postCycleGrowthBudgetMiB']==32 and budget['closeBudgetMs']==2000
    growth=[];warm=rows[0]['afterCloseTree']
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
                unix_ms=int(p['birthFileTime100ns'])/10000-11644473600000
                assert abs(unix_ms-label['creationTime'])<2
                name=label['type']+(':'+label['serviceName'] if label.get('serviceName') else '')
            else:name=p['name']
            totals[name]=totals.get(name,0)+p['rssBytes']
        assert sum(totals.values())==row['afterCloseTree']['rssBytes']
        return totals
    peak_index=growth.index(max(growth));base_roles=roles(rows[0]);peak_roles=roles(rows[peak_index]);final_roles=roles(rows[-1])
    delta=lambda values:{k:(values.get(k,0)-base_roles.get(k,0))/1048576 for k in sorted(set(values)|set(base_roles))}
    return {'receipt':path,'status':g['status'],'cycles':count,'frames':sum(r['completedFrames'] for r in rows),'ticks':sum(r['committedTicks'] for r in rows),'audioPairs':count*32,'maxGrowthMiB':max(growth),'peakCycle':peak_index+1,'peakRoleGrowthMiB':delta(peak_roles),'finalRoleGrowthMiB':delta(final_roles),'finalGrowthMiB':growth[-1],'firstOverBudgetCycle':next((i+1 for i,g in enumerate(growth) if g>32),None),'maxCloseMs':max(r['closeMs'] for r in rows),'qualification':'NOT_RUN'}
for name,fn in [('component-work-behavior-pixels',components),('exact-product-extraction',source_equivalence)]+[(f'lifecycle-{n}',lambda p=p,n=n:lifecycle(p,n)) for p,n in zip(sys.argv[3:],[6,30])]:
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})
bind(Path(__file__))
report={'identity':'r16-runtime-details-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':bindings,'qualification':'NOT_RUN','limits':'Integrity and component work only; lifecycle failures remain failures. Physical150%, distinct device and full qualification not established.'}
(OUT/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(report['status'],OUT/'result.json')
sys.exit(0 if report['status']=='PASS' else 1)
