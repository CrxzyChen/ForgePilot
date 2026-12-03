"""Resolve disjoint sampled live GPU allocations; never infer OS bytes from them."""
import bisect
import hashlib
import io
import json
from pathlib import Path
import sys
import zipfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()

receipt_path=Path(sys.argv[1]).resolve();receipt=read(receipt_path);root=receipt_path.parent
assert receipt['status']=='COLLECTED_DIAGNOSTIC' and receipt['workloadStatus']=='PASS' and receipt['completedCycles']==39
assert receipt['changedInputs']==[] and not receipt.get('heapFailure')
assert receipt['heapOptions']==dict(mode='gpu',samplingRate=65536,stackMode='native-with-thread-names')
assert len(receipt['heapCoverage'])==9
hashes={**receipt['hashes'],**receipt['artifactHashes']}
for p,h in hashes.items():assert sha(p)==h,p
attribution=read(receipt['attribution']);cycles_path=root/'cycles.json';cycles=read(cycles_path)
assert len(cycles)==39 and sum(c['completedFrames'] for c in cycles)==4680
assert attribution['selected']==[6,7,8,18,19,20,36,37,38]
assert attribution['status']=='COLLECTED_DIAGNOSTIC' and not attribution['forcedGc']
archive=ROOT/'artifacts/engine-functional/r16-native-heap-sampling/electron-v44.1.1-win32-x64-symbols.zip'
assert sha(archive)=='311906b252e0beb62fb461f6e4a8ba028a87408bca8a75671755944e161a5963'
events=[];module_id=None;required=set();identity=None
for row in attribution['rows']:
    assert row['status']=='SEALED' and row['dump']['success'] and not row['forcedGc']
    assert row['requestBefore']<=row['requestAfter']<=row['completed'] and not row['seal'].get('dataLossOccurred')
    path=root/f"native-memory-{row['cycle']}-trace.json"
    assert path.stat().st_size==row['bytes']<=attribution['limits']['traceBytes']
    trace=read(path);gpu=[m for m in row['metrics'] if m['type']=='GPU'];assert len(gpu)==1;pid=gpu[0]['pid']
    native=[p for p in cycles[row['cycle']]['afterCloseTree']['processes'] if p['pid']==pid]
    assert len(native)==1 and native[0]['status']=='MEASURED'
    current=(pid,native[0]['birthFileTime100ns'])
    if identity is None:identity=current
    assert identity==current
    heap_events=[e for e in trace['traceEvents'] if e.get('pid')==pid and 'heaps_v2' in e.get('args',{}).get('dumps',{})]
    assert len(heap_events)==1;event=heap_events[0];assert event['id']==row['dump']['dumpGuid']
    ordinary=[e for e in trace['traceEvents'] if 'allocators' in e.get('args',{}).get('dumps',{}) and 'heaps_v2' not in e['args']['dumps']]
    assert len({(e['ts'],e['id']) for e in ordinary})==1
    for role in ['Browser','Tab','GPU']:
        owners=[m for m in row['metrics'] if m['type']==role];assert len(owners)==1
        assert any(e['pid']==owners[0]['pid'] for e in ordinary)
    data=event['args']['dumps'];heap=data['heaps_v2'];assert heap['version']==1
    modules=data['process_mmaps']['vm_regions'];electron=[m for m in modules if m['mf'].lower().endswith('electron.exe')]
    assert len(electron)==1;electron=electron[0];assert electron['df']=='electron.exe.pdb'
    if module_id is None:module_id=electron['id']
    assert module_id==electron['id']
    start=int(electron['sa'],16);end=start+int(electron['sz'],16)
    for entry in heap['maps']['strings']:
        if entry['string'].startswith('pc:'):
            pc=int(entry['string'][3:],16)
            if start<=pc<end:required.add(pc-start)
    events.append(dict(row=row,event=event,native=native[0],ordinaryGroup=list(next(iter({(e['ts'],e['id']) for e in ordinary})))))
assert len(events)==9
addresses=sorted(required);symbols={}
with zipfile.ZipFile(archive) as zipped:
    members=[n for n in zipped.namelist() if n.endswith('electron.exe.sym')];assert len(members)==1;member=members[0]
    with zipped.open(member) as raw:
        for number,line in enumerate(io.TextIOWrapper(raw,encoding='utf8'),1):
            if number==1:
                header=line.strip();assert header.split()==['MODULE','windows','x86_64',module_id,'electron.exe.pdb']
            if not line.startswith('FUNC '):continue
            payload=line.rstrip('\n')[7:] if line.startswith('FUNC m ') else line.rstrip('\n')[5:]
            address,size,parameter,name=payload.split(' ',3);start=int(address,16);end=start+int(size,16)
            index=bisect.bisect_left(addresses,start)
            while index<len(addresses) and addresses[index]<end:
                rva=addresses[index];symbol=dict(name=name,start=start,size=end-start,line=number,record=line.rstrip('\n'))
                if rva in symbols:assert symbols[rva]==symbol
                symbols[rva]=symbol;index+=1
assert symbols
frames={};samples=[]
for item in events:
    row,event,native=item['row'],item['event'],item['native'];data=event['args']['dumps'];heap=data['heaps_v2'];modules=data['process_mmaps']['vm_regions']
    strings={r['id']:r['string'] for r in heap['maps']['strings']};nodes={r['id']:r for r in heap['maps']['nodes']};types={r['id']:strings[r['name_sid']] for r in heap['maps']['types']}
    assert len(strings)==len(heap['maps']['strings']) and len(nodes)==len(heap['maps']['nodes']) and len(types)==len(heap['maps']['types'])
    def frame(value):
        if not value.startswith('pc:'):
            key='label:'+value;frames[key]=dict(kind='label',name=value);return key
        pc=int(value[3:],16);found=[m for m in modules if int(m['sa'],16)<=pc<int(m['sa'],16)+int(m['sz'],16)]
        assert len(found)<=1
        if not found:
            key=f'unmapped:{identity[0]}:{value}';frames[key]=dict(kind='unmapped',name=value);return key
        module=found[0];rva=pc-int(module['sa'],16);key=f"{module['id']}:{rva:x}";label=module['mf'].replace('\\','/').split('/')[-1]
        symbol=symbols.get(rva) if module['id']==module_id else None
        result=dict(kind='function' if symbol else 'module-offset',module=label,moduleId=module['id'],rva=rva,name=symbol['name'] if symbol else f'{label}+0x{rva:x}')
        if symbol:result['symbol']=symbol
        if key in frames:assert frames[key]==result
        frames[key]=result;return key
    cache={}
    def stack(node):
        if node in cache:return cache[node]
        original_node=node;seen=set();chain=[]
        while node is not None:
            assert node not in seen;seen.add(node);n=nodes[node];chain.append(frame(strings[n['name_sid']]));node=n.get('parent')
        cache[original_node]=chain;return chain
    allocations=[]
    for allocator,values in heap['allocators'].items():
        assert len({len(values[k]) for k in ['sizes','counts','types','nodes']})==1
        for index,(size,count,typ,node) in enumerate(zip(values['sizes'],values['counts'],values['types'],values['nodes'])):
            assert isinstance(size,int) and size>=0 and isinstance(count,int) and count>=0
            allocations.append(dict(allocator=allocator,index=index,node=node,type=types[typ],estimatedBytes=size,estimatedCount=count,stack=stack(node)))
    assert allocations
    samples.append(dict(cycle=row['cycle'],dpi=row['geometry']['dpi'],pid=identity[0],birth=identity[1],requestGuid=row['dump']['dumpGuid'],heapGroup=[event['ts'],event['id']],ordinaryGroup=item['ordinaryGroup'],
        nativeBoundaryPrivateMiB=native['privateBytes']/1048576,estimatedLiveBytes=sum(a['estimatedBytes'] for a in allocations),allocations=allocations))
comparisons=[]
def fold(row):
    groups={}
    for a in row['allocations']:
        key=(a['allocator'],a['type'],tuple(a['stack']));groups[key]=groups.get(key,0)+a['estimatedBytes']
    assert sum(groups.values())==row['estimatedLiveBytes'];return groups
for dpi in [1,1.5,2]:
    selected=[s for s in samples if s['dpi']==dpi];assert len(selected)==3
    for a,b in [(0,1),(1,2),(0,2)]:
        left,right=selected[a],selected[b];old,new=fold(left),fold(right)
        changes=[dict(allocator=k[0],type=k[1],stack=list(k[2]),before=old.get(k,0),after=new.get(k,0),delta=new.get(k,0)-old.get(k,0)) for k in old.keys()|new.keys()]
        changes.sort(key=lambda c:c['delta'],reverse=True)
        assert sum(c['delta'] for c in changes)==right['estimatedLiveBytes']-left['estimatedLiveBytes']
        comparisons.append(dict(dpi=dpi,fromCycle=left['cycle'],toCycle=right['cycle'],beforeBytes=left['estimatedLiveBytes'],afterBytes=right['estimatedLiveBytes'],changes=changes))
for p in [Path(__file__).resolve(),receipt_path,cycles_path,archive]:hashes[str(p)]=sha(p)
result=dict(identity='studio-gpu-native-heap-analysis/1',status='ANALYZED_DIAGNOSTIC',qualification='NOT_RUN',moduleId=module_id,symbolMember=member,symbolHeader=header,
    requestedAddresses=len(addresses),resolvedAddresses=len(symbols),frames=frames,samples=samples,comparisons=comparisons,hashes=hashes,
    limitations=['Disjoint sampled live allocations and estimates; not exact allocation counts, OS private memory or a leak proof.',
    'GPU heap event matches the requested GUID; ordinary allocator export has its own ID/time and is validated independently. No nearest-time joining or overlapping sums.',
    'Profiler is enabled after startup, so earlier allocations are not sampled. Profiler overhead is unqualified.',
    'External-module offsets and unresolved PCs remain explicit. All raw traces, decreases and earlier failures are retained.'])
target=root/'native-heap-analysis.json';target.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(target),status=result['status'],requested=len(addresses),resolved=len(symbols),samples=[dict(cycle=s['cycle'],dpi=s['dpi'],estimatedLiveMiB=s['estimatedLiveBytes']/1048576,rows=len(s['allocations'])) for s in samples])))
