"""Attribute all120 inputs on the renderer clock; never equate waits with GPU time."""
import copy,hashlib,json,math,pathlib,sys
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(values):
    values=sorted(values);n=len(values)
    return dict(samples=n,p50=values[math.ceil(n*.5)-1],p95=values[math.ceil(n*.95)-1],maximum=values[-1])if n else None
def analyze(r):
    assert r['status']=='PASS'and len(r['inputs'])==len(r['inputRendererTimes'])==120
    trace=r['presentationInputTrace'];events=trace['rows'];assert trace['overflow']==0 and 0<len(events)<=16384
    assert all(len(e)==5 and all(isinstance(x,(int,float))and math.isfinite(x)for x in e)for e in events)
    assert all(b[1]>=a[1]for a,b in zip(events,events[1:]));assert all(1<=e[0]<=15 for e in events)
    submissions=[e for e in events if e[0]==1];assert len({e[2]for e in submissions})==len(submissions)
    assert all(e[3]in[0,1]for e in submissions)
    commits=[e for e in events if e[0]==9];assert len(commits)==120
    assert len({e[4]for e in commits})==120
    result=[]
    for i,(input,times)in enumerate(zip(r['inputs'],r['inputRendererTimes'])):
        assert input['index']==i and input['ack']['tick']==times['tick']
        seq=input['ack']['inputSequence'];matches=[e for e in commits if e[4]==seq];assert len(matches)==1;committed=matches[0]
        assert times['started']<=times['ended'] and committed[1]>=times['started'] and committed[3]>input['ack']['tick']
        fresh=[e for e in events if e[0]==14 and e[1]>=committed[1]and e[3]>=committed[3]];assert fresh;published=fresh[0]
        old=[e for e in events if e[0]==14 and committed[1]<=e[1]<published[1]];assert all(e[3]<committed[3]for e in old)
        warm=[e for e in events if e[0]==11 and e[3]==published[3]and times['started']<=e[1]<=published[1]];assert len(warm)<=1
        output=[e for e in events if e[0]==6 and e[1]>=published[1]and e[3]==published[3]and e[4]==0];assert output
        result.append(dict(index=i,inputSequence=seq,ackTick=input['ack']['tick'],commitTick=committed[3],publishedTick=published[3],commandMs=times['ended']-times['started'],commandToCommitMs=committed[1]-times['started'],commitToPublicationMs=published[1]-committed[1],commandToPublicationMs=published[1]-times['started'],upperBoundMs=input['upperBoundMs'],oldPublications=len(old),oldTicks=[e[3]for e in old],warmStartAfterCommitMs=warm[0][1]-committed[1]if warm else None,warmStartToPublicationMs=published[1]-warm[0][1]if warm else None))
    fence=[]
    for submitted in submissions:
        polls=[e for e in events if e[0]==2 and e[2]==submitted[2]]
        ready=[e for e in polls if e[3]in[37146,37148]]
        assert all(e[3]in[37146,37147,37148]for e in polls)
        fence.append(dict(id=submitted[2],role='main-draw'if submitted[3]else'controller-output',polls=len(polls),observedReadyAfterMs=ready[0][1]-submitted[1]if ready else None,pendingPolls=sum(e[3]==37147 for e in polls)))
    return result,fence
raw=pathlib.Path(sys.argv[1]).resolve();r=read(raw);cohort,fences=analyze(r)
negative=[]
for name,corrupt in [('missing-input',lambda x:x['inputs'].pop()),('missing-commit',lambda x:x['presentationInputTrace']['rows'].remove(next(e for e in x['presentationInputTrace']['rows']if e[0]==9))),('overflow',lambda x:x['presentationInputTrace'].__setitem__('overflow',1)),('duplicate-fence',lambda x:next(e for e in x['presentationInputTrace']['rows']if e[0]==1).__setitem__(2,next(e for e in x['presentationInputTrace']['rows']if e[0]==1 and e[2]>1)[2])),('wrong-input-sequence',lambda x:x['inputs'][2]['ack'].__setitem__('inputSequence',999999)),('nonmonotonic-time',lambda x:x['presentationInputTrace']['rows'][1].__setitem__(1,-1))]:
    broken=copy.deepcopy(r);corrupt(broken)
    try:analyze(broken)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
fields=['commandMs','commandToCommitMs','commitToPublicationMs','commandToPublicationMs','upperBoundMs','warmStartAfterCommitMs','warmStartToPublicationMs']
summary={key:stats([v[key]for v in cohort if v[key]is not None])for key in fields}
summary.update(inputsWithOldPublications=sum(v['oldPublications']>0 for v in cohort),inputsWithoutOldPublications=sum(v['oldPublications']==0 for v in cohort),warmStartsAttributed=sum(v['warmStartAfterCommitMs']is not None for v in cohort),unattributedStartInputs=[v['index']for v in cohort if v['warmStartAfterCommitMs']is None],fenceRoles={role:dict(count=sum(f['role']==role for f in fences),observedReadyAfterMs=stats([f['observedReadyAfterMs']for f in fences if f['role']==role and f['observedReadyAfterMs']is not None]))for role in ['main-draw','controller-output']})
files=[raw,pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-INPUT-CAUSAL-TIMELINE.json').resolve()]
out=raw.parent/'input-causal-analysis.json';assert not out.exists()
report=dict(identity='n08-input-causal-analysis/1',status='FULL120_COHORT_ATTRIBUTED',qualification='NOT_QUALIFICATION',summary=summary,cohort=cohort,fences=fences,negativeControls=negative,limitations=['Event14 is GL draw publication, not compositor/physical display. Original upper bound still includes PNG observation.','Fence ready interval includes browser scheduling, command service and automatic READ shadow copies; it is not measured GPU execution time.','Eight or other unmatched starts are explicitly unattributed because hook11 observes warm starts only.','Overload warmup failure remains separately retained; this successful diagnostic collection does not waive it.'],hashes={str(p):sha(p)for p in files})
out.write_bytes((json.dumps(report,indent=2)+'\n').encode());print(json.dumps(dict(path=str(out),summary=summary,negativeControls=negative)))
