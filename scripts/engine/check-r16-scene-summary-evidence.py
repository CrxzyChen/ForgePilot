"""Verify content-checked scene summaries and preserve actual full Studio outcomes."""
import hashlib,json,sys,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-scene-summary'))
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


def component():
    b=gate(sys.argv[1],5,True);c=gate(sys.argv[2],5)
    assert [v['status'] for v in b['cases']]==['FAIL','PASS','PASS','PASS','FAIL']
    assert c['status']=='PASS' and c['failures']==[]
    def work(g):return read(next(p for p in g['artifactHashes'] if Path(p).name=='work.json'))
    before=work(b);after=work(c)
    assert before['lists']==after['lists']==before['reads']==after['reads']==200
    assert before['parses']==200 and after['parses']==0 and before['objects']==after['objects']>=200
    spec=read('docs/testing/R16-SCENE-SUMMARY.json')
    original=bind(spec['source'],spec['sha256']).read_text(encoding='utf8')
    current=bind('studio/workspace/scene-authoring-service.ts').read_text(encoding='utf8')
    # Restrict the actual product change to the class entry/list/read section.
    assert current.split('function parseSceneDocument(')[0]==original.split('export class SceneAuthoringService')[0]
    marker='  mutate(command: string, input: Record<string, unknown>): AuthoringMutation {'
    assert current.split(marker)[1]==original.split(marker)[1]
    old=original.split('    if (\n      value.schemaVersion',1)[1].split('\n  mutate(',1)[0]
    new=current.split('  if (\n    value.schemaVersion',1)[1].split('\ntype SceneSummary',1)[0]
    # Whitespace aside, the schema condition/error and returned tree are unchanged.
    assert ''.join(old.split())==''.join(new.split())
    for fragment in ['path.length + id.length + name.length + space.length <= 4096','this.#sceneSummaries.size >= 128',
        "createHash('sha256').update(bytes).digest('hex')",'if (!present.has(path)) this.#sceneSummaries.delete(path);']:
        assert fragment in current
    return {'baseline':sys.argv[1],'candidate':sys.argv[2],'before':before,'after':after,'behaviorCases':5,
      'bound':'Owner-local FIFO128, primitive strings only,4096 UTF16 units per entry; exact content hash on every lookup.',
      'preserved':'Original schema/error/return semantics and entire mutate/body/path implementation.'}

def regression():
    path=sys.argv[3];g=gate(path,4)
    assert g['status']=='PASS' and g['failures']==[]
    return {'receipt':path,'cases':4,'scope':'Original fresh read, deep caller isolation, proposal/disk isolation, same-size restored-mtime, special key and all original errors.'}

def historical_stack():
    path='artifacts/engine-functional/R16/post-settled-loop-allocation-sampling/run-WV23iz/result.json'
    g=read(path);spec=read('docs/testing/R16-SCENE-SUMMARY.json')
    source=next(p for p in g['hashes'] if p.replace('\\','/').endswith('studio/workspace/scene-authoring-service.ts'))
    assert g['hashes'][source]==spec['sha256']
    raw_path=next(p for p in g['artifactHashes'] if Path(p).name=='main-allocations.json')
    raw=json.loads(bind(raw_path,g['artifactHashes'][raw_path]).read_text(encoding='utf8'))
    selected=[]
    def visit(node,parents):
        if node['callFrame']['functionName']=='readFileSync' and node['selfSize'] and any(p['callFrame']['functionName']=='readScene' for p in parents):
            selected.append({'node':node['id'],'bytes':node['selfSize'],'stack':[p['callFrame'] for p in parents]+[node['callFrame']]})
        for child in node['children']:visit(child,parents+[node])
    visit(raw['reply']['profile']['head'],[])
    assert len(selected)==5 and sum(n['bytes'] for n in selected)==35448684
    return {'receipt':path,'raw':raw_path,'stacks':selected,'estimatedSelfBytes':35448684,
      'scope':'Historical six-cycle sampled cumulative allocations with unchanged pre-change scene source; not current allocation, retained memory, RSS attribution or causality.'}

checks=[('component-work-behavior-bounded-source',component),('original-scene-read-regression',regression),('historical-scene-read-allocation-context',historical_stack)]
checks += [(f'lifecycle-{n}',lambda p=p,n=n:lifecycle(p,n)) for p,n in zip(sys.argv[4:],[6,30])]
for name,fn in checks:
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})
bind(Path(__file__))
report={'identity':'r16-scene-summary-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':bindings,'qualification':'NOT_RUN','limits':'Work and evidence integrity only. Actual lifecycle failures stay FAIL; qualification remains NOT_RUN.'}
(OUT/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(report['status'],OUT/'result.json');sys.exit(0 if report['status']=='PASS' else 1)
