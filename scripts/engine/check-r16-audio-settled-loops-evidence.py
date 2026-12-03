"""Verify the loop-plan witness, original event equivalence and real lifecycle results."""
import hashlib,json,sys,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-audio-settled-loops'))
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
def artifact(g,name):return read(next(p for p in g['artifactHashes'] if Path(p).name==name))
def work_and_source():
    b=gate(sys.argv[1],3,True);c=gate(sys.argv[2],3)
    assert [v['status'] for v in b['cases']]==['FAIL','PASS','PASS'] and all(v['status']=='PASS' for v in c['cases'])
    before=artifact(b,'hot.json');after=artifact(c,'hot.json')
    assert before['updates']==after['updates']==600 and before['voices']==after['voices']==32
    assert before['counts']==dict(setConstructs=600,setAdds=19200,mapGets=19200,mapValues=600)
    assert after['counts']==dict(setConstructs=0,setAdds=0,mapGets=0,mapValues=0)
    assert before['work']==after['work']
    events={}
    for name,count in [('transitions.json',487),('pending-mixed.json',67)]:
        old=artifact(b,name);new=artifact(c,name)
        assert old['original']==old['candidate']==new['original']==new['candidate']
        assert len(new['candidate']['log'])==count;events[name]=count
    spec=read('docs/testing/R16-AUDIO-SETTLED-LOOPS.json')
    original=bind(spec['source'],spec['sha256']).read_text(encoding='utf8')
    product=bind('studio/electron/renderer/native-audio-output-v2.ts').read_text(encoding='utf8')
    additions=[
      '  #settledLoopRows: Row[] | undefined;\n',
      '      this.#settledLoopRows = undefined;\n',
      '    this.#settledLoopRows = undefined;\n',
      '''    // A settled, owned loop plan has no Tick-dependent endpoint. Its device
    // cursors already own playback; new plans and every retirement invalidate
    // this witness. Nonloop/pending/failed plans never establish it.
    if (this.#settledLoopRows === this.#rows) return;
''',
      '    let settledLoops = this.#rows.length > 0;\n',
      '        if (!voice.playing || !voice.loop) settledLoops = false;\n',
      '''      if (settledLoops && this.#available && this.#live.size === this.#rows.length)
        this.#settledLoopRows = this.#rows;
''']
    for added in additions:
        # Whole lines distinguish the two invalidation sites despite shared suffixes.
        assert ('\n'+added) in product,added
        product=product.replace('\n'+added,'\n',1)
    assert product==original,'Unexpected product change beyond settled plan reuse'
    return {'baseline':sys.argv[1],'candidate':sys.argv[2],'before':before,'after':after,'exactEventCounts':events,'source':'Seven bounded insertions; all original validation, planning, device ownership, PCM scan and phase logic preserved.'}
def regressions():
    paths=[('artifacts/engine-functional/R16/audio2-output/run-6FkUoo/result.json',11),('artifacts/engine-functional/R16/audio2-live-loop-reuse/run-1Uoo16/result.json',4)]
    for p,n in paths:
        g=gate(p,n);assert g['status']=='PASS' and not g['failures']
    return {'receipts':[p for p,_ in paths],'cases':15,'scope':'Original assertions including real runtime720Tick batches; injected output device is not endpoint qualification.'}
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
checks=[('bounded-work-source-and-event-equivalence',work_and_source),('original-output-regressions',regressions)]
checks += [(f'lifecycle-{n}',lambda p=p,n=n:lifecycle(p,n)) for p,n in zip(sys.argv[3:],[6,30])]
for name,fn in checks:
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})
bind(Path(__file__))
report={'identity':'r16-audio-settled-loops-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':bindings,'qualification':'NOT_RUN','limits':'Integrity and work only; lifecycle failures retained. No actual endpoint, acoustic or whole R16 qualification.'}
(OUT/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(report['status'],OUT/'result.json');sys.exit(0 if report['status']=='PASS' else 1)
