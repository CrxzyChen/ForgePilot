"""Keep raw node identities, unknown nodes and every observed paint window."""
import collections
import hashlib
import json
from pathlib import Path
import sys

read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
folder=Path(sys.argv[1]).resolve();hashes={};rows=[]
def bind(name):
    p=folder/name;hashes[str(p)]=sha(p);return read(p)
receipt=bind('workbench-result.json')
assert receipt['status']=='PASS' and receipt['cycles']==3 and not receipt.get('failure')
assert receipt['errors']==receipt['consoleErrors']==[]
traces=bind('paint-traces.json');assert len(traces['rows'])==6
for row in traces['rows']:
    assert row['status']=='SEALED'
    nodes={}
    def walk(node,ancestors):
        attrs=node.get('attributes',[]);attrs=dict(zip(attrs[::2],attrs[1::2]))
        identity=dict(tag=node['nodeName'],attributes=attrs)
        nodes[node['backendNodeId']]=dict(**identity,ancestors=ancestors[-4:])
        for child in node.get('children',[]):walk(child,ancestors+[identity])
    for phase in ['before','after']:walk(bind(row['stem']+'-'+phase+'-dom.json')['root'],[])
    events=bind(row['stem']+'-trace.json')['traceEvents'];groups=collections.Counter();reasons=collections.Counter();unknown=collections.Counter();observed={}
    for event in events:
        if event['name'] not in ['Paint','LayoutInvalidationTracking','StyleRecalcInvalidationTracking']:continue
        data=event.get('args',{}).get('data',{});node_id=data.get('nodeId');node=nodes.get(node_id)
        key=(event['name'],node_id,data.get('nodeName'),data.get('reason'));observed[key]=node
        reasons[key]+=1
        if not node:unknown[event['name']]+=1;category='unmapped-or-retired'
        elif node['tag']=='ARTICLE' and any(a['attributes'].get('class')=='runtime-summary-grid' for a in node['ancestors']):category='runtime-summary-card'
        elif any(a['attributes'].get('class')=='runtime-summary-grid' for a in node['ancestors']):category='runtime-summary-content'
        elif node['attributes'].get('class')=='status-bar':category='status-bar'
        elif node['tag']=='#document':category='document'
        else:category='other'
        groups[(event['name'],category)]+=1
    assert any(e['name']=='Paint' for e in events)
    rows.append(dict(cycle=row['cycle'],frame=row['frame'],eventCount=len(events),
        groups=[dict(event=k[0],category=k[1],count=v) for k,v in sorted(groups.items())],unknown=dict(unknown),
        identities=[dict(event=k[0],backendNodeId=k[1],traceNodeName=k[2],reason=k[3],count=v,node=observed[k]) for k,v in reasons.most_common()]))
hashes[str(Path(__file__).resolve())]=sha(__file__)
result=dict(identity='studio-paint-invalidation-analysis/1',status='ANALYZED_DIAGNOSTIC',qualification='NOT_RUN',rows=rows,hashes=hashes,
    limitations=['Trace counts are not allocation bytes; no claim of causal OS-private growth.', 'Only exact backend IDs in snapshots are mapped. Replaced nodes absent from both snapshots remain explicit.'])
(folder/'paint-analysis.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
print(json.dumps(dict(result=str(folder/'paint-analysis.json'),rows=[dict(cycle=r['cycle'],frame=r['frame'],groups=r['groups']) for r in rows])))
