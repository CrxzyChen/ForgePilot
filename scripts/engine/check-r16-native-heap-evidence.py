"""Independently verify sampled native heaps, stack resolution and full workload."""
import hashlib
import io
import json
from pathlib import Path
import sys
import tempfile
import traceback
import zipfile

ROOT=Path(__file__).resolve().parents[2]
gate_path=Path(sys.argv[1]); analysis_path=Path(sys.argv[2])
out=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-native-heap-sampling'))
bindings={}; cases=[]
def bind(path,expected=None):
    p=ROOT/path
    with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
    assert expected is None or h==expected,str(p)
    bindings[str(p)]=h;return p
def read(path):return json.loads(bind(path).read_text(encoding='utf8'))
g=read(gate_path);a=read(analysis_path);folder=analysis_path.parent
trace=read(folder/'native-memory-trace.json');dumps=read(folder/'memory-dumps.json')
events=[e for e in trace['traceEvents'] if 'heaps_v2' in e.get('args',{}).get('dumps',{})]
def source_and_work():
    assert g['status']=='PASS' and len(g['cases'])==1 and g['failures']==g['skips']==g['changedInputs']==[]
    correction=folder/'label-correction.json'
    labels=read(correction) if correction.exists() else None
    for p,h in {**g['hashes'],**g['artifactHashes']}.items():
        if labels and p.replace('\\','/').endswith('scripts/engine/check-r16-native-heap-sampling.ts'):
            bind(labels['originalDriver'],h)
        else:bind(p,h)
    specialization=read(folder/'specialization.json')
    original=bind(specialization['original'],specialization['originalSha256']).read_text(encoding='utf8')
    candidate=bind(specialization['candidate'],specialization['candidateSha256']).read_text(encoding='utf8')
    rebuilt=original
    for edit in specialization['edits']:
        assert rebuilt.count(edit['before'])==1
        rebuilt=rebuilt.replace(edit['before'],edit['after'],1)
    assert rebuilt==candidate and specialization['productChange'] is False
    rows=read(folder/'cycles.json');result=read(folder/'workbench-result.json')
    count=len(dumps);assert count in [6,30] and len(rows)==result['cycles']==count and result['status']=='PASS'
    assert result['errors']==result['consoleErrors']==[]
    warm=rows[0]['afterCloseTree'];ticks=0
    for i,r in enumerate(rows):
        assert r['cycle']==i and r['completedFrames']==len(r['frames'])==120
        assert len({f['captureSha256'] for f in r['frames']})==120
        assert r['committedTicks']==r['lastTick']-r['firstTick']>=120;ticks+=r['committedTicks']
        assert r['audioClosed']['starts']==r['audioClosed']['stops']==(i+1)*32
        assert r['audioClosed']['liveCursors']==0 and r['audioClosed']['contexts']==[]
        tree=r['afterCloseTree'];assert tree['status']=='MEASURED'
        assert (tree['rootPid'],tree['rootBirth'])==(warm['rootPid'],warm['rootBirth'])
        assert tree['rssBytes']==sum(p['rssBytes'] for p in tree['processes'])
    return {'cycles':count,'frames':count*120,'ticks':ticks,'audioPairs':count*32,'labelCorrection':labels,'qualification':'NOT_RUN'}
def raw_partition():
    assert len(a['samples'])==len(dumps)
    seen=set();total=0
    for i,(sample,dump) in enumerate(zip(a['samples'],dumps)):
        assert sample['cycle']==i+1 and sample['guid']==dump['result']['dumpGuid'] and sample['dpi']==dump['geometry']['dpi']
        identity={p['pid']:p for p in dump['tree']['processes']};metrics={p['pid']:p for p in dump['metrics']}
        for p in sample['processes']:
            matches=[e for e in events if (e['id'],e['pid'])==(sample['guid'],p['pid'])];assert len(matches)==1
            event=matches[0];heap=event['args']['dumps']['heaps_v2'];maps=heap['maps']
            strings={v['id']:v['string'] for v in maps['strings']};nodes={v['id']:v for v in maps['nodes']};types={v['id']:strings[v['name_sid']] for v in maps['types']}
            assert p['birth']==identity[p['pid']]['birthFileTime100ns'] and p['role']==metrics[p['pid']]['type']
            expected_count=sum(len(x['sizes']) for x in heap['allocators'].values());assert expected_count==len(p['allocations'])
            for row in p['allocations']:
                key=(sample['guid'],p['pid'],row['allocator'],row['index']);assert key not in seen;seen.add(key)
                raw=heap['allocators'][row['allocator']];j=row['index']
                assert row['estimatedBytes']==raw['sizes'][j] and row['estimatedCount']==raw['counts'][j] and row['node']==raw['nodes'][j] and row['type']==types[raw['types'][j]]
                chain=[];node=row['node'];visited=set()
                while node is not None:
                    assert node not in visited;visited.add(node);n=nodes[node];chain.append(strings[n['name_sid']]);node=n.get('parent')
                assert len(chain)==len(row['stack'])
                for raw_frame,frame_key in zip(chain,row['stack']):
                    frame=a['frames'][frame_key]
                    if not raw_frame.startswith('pc:'):
                        assert frame=={'raw':raw_frame,'kind':'label','name':raw_frame};continue
                    address=int(raw_frame[3:],16)
                    modules=[m for m in event['args']['dumps']['process_mmaps']['vm_regions'] if int(m['sa'],16)<=address<int(m['sa'],16)+int(m['sz'],16)]
                    if not modules:assert frame['kind']=='unmapped' and frame['raw']==raw_frame;continue
                    assert len(modules)==1;m=modules[0]
                    assert frame['moduleId']==m['id'] and frame['rva']==address-int(m['sa'],16)
                    assert frame['module']==m['mf'].replace('\\','/').split('/')[-1]
                total+=row['estimatedBytes']
            assert p['estimatedLiveBytes']==sum(r['estimatedBytes'] for r in p['allocations'])
    assert len(seen)==sum(len(v['sizes']) for e in events for v in e['args']['dumps']['heaps_v2']['allocators'].values())
    return {'events':len(events),'disjointRows':len(seen),'summedSampleEstimatesAcrossSeparateDumps':total,'note':'Cross-dump total is an integrity checksum, not simultaneously live bytes.'}
def symbols():
    for p,h in a['hashes'].items():bind(p,h)
    archive=next(Path(p) for p in a['hashes'] if p.endswith('-symbols.zip'))
    release=read(ROOT/'artifacts/engine-functional/r16-native-heap-sampling/release-44.1.1.json')
    asset=next(x for x in release['assets'] if x['name']==archive.name)
    assert asset['size']==archive.stat().st_size and asset['digest']=='sha256:'+bindings[str(archive)]
    required={}
    for frame in a['frames'].values():
        if frame['kind']!='function':continue
        s=frame['symbol'];assert frame['moduleId']==a['moduleId'] and s['start']<=frame['rva']<s['start']+s['size'] and frame['name']==s['name']
        required[s['line']]=s['record']
    with zipfile.ZipFile(archive) as z,z.open(a['symbolMember']) as raw:
        for i,line in enumerate(io.TextIOWrapper(raw,encoding='utf8'),1):
            if i==1:assert line.strip()==a['symbolHeader'] and line.split()[3]==a['moduleId']
            if i in required:assert line.rstrip('\n')==required.pop(i)
    assert required=={}
    return {'moduleId':a['moduleId'],'releaseAsset':asset['browser_download_url'],'resolved':a['resolvedAddresses'],'requested':a['requestedAddresses'],'unresolved':a['requestedAddresses']-a['resolvedAddresses']}
def comparisons():
    for c in a['comparisons']:
        first=a['samples'][c['fromCycle']-1];last=a['samples'][c['toCycle']-1];assert first['dpi']==last['dpi']==c['dpi']
        before=next(p for p in first['processes'] if p['pid']==c['pid']);after=next(p for p in last['processes'] if p['pid']==c['pid']);assert before['birth']==after['birth']
        def fold(p):
            d={}
            for r in p['allocations']:
                key=(r['allocator'],r['type'],tuple(r['stack']));d[key]=d.get(key,0)+r['estimatedBytes']
            return d
        x,y=fold(before),fold(after);expected=sorted([y.get(k,0)-x.get(k,0) for k in x.keys()|y.keys()],reverse=True)[:20]
        assert [r['delta'] for r in c['largestGrowth']]==expected
        for r in c['largestGrowth']:
            k=(r['allocator'],r['type'],tuple(r['stack']));assert (r['before'],r['after'],r['delta'])==(x.get(k,0),y.get(k,0),y.get(k,0)-x.get(k,0))
        assert c['beforeBytes']==sum(x.values()) and c['afterBytes']==sum(y.values())
    return {'comparisons':len(a['comparisons']),'sameDpr':True,'noInclusiveStackSum':True}
for name,fn in [('exact-source-and-original-workload',source_and_work),('raw-native-sample-and-module-partition',raw_partition),('release-digest-and-symbol-records',symbols),('same-DPR-live-sample-comparisons',comparisons)]:
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})
bind(Path(__file__))
result={'identity':'r16-native-heap-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':bindings,'qualification':'NOT_RUN','limits':'Evidence integrity and estimated native allocation attribution; not exact live sizes, RSS causality, leak proof or round acceptance.'}
(out/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(result['status'],out/'result.json');sys.exit(0 if result['status']=='PASS' else 1)
