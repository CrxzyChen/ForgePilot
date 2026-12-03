"""Independently fold the raw allocation tree; never treat caller context as RSS."""
import hashlib,json,sys,tempfile
from pathlib import Path

root=Path(__file__).resolve().parents[2]
path=root/sys.argv[1]
report=json.loads(path.read_text(encoding='utf8'))
assert report['status']=='ANALYZED' and report['qualification']=='NOT_RUN'
bindings={}
def bind(p,h=None):
 p=root/p
 with p.open('rb') as f:actual=hashlib.file_digest(f,'sha256').hexdigest()
 assert h is None or h==actual,p
 bindings[str(p)]=actual
 return p
bind(path)
for p,h in report['hashes'].items():bind(p,h)
old=json.loads(bind(path.parent/'current-allocation-analysis.json').read_text(encoding='utf8'))
rows=[]
assert [s['role'] for s in report['summaries']]==['renderer','main']
for summary in report['summaries']:
 role=summary['role']
raw_roles={s['role']:s for s in report['summaries']}
for role,filename in [('renderer','renderer-allocations-5.json'),('main','main-allocations.json')]:
 summary=raw_roles[role]
 profile=json.loads(bind(path.parent/filename).read_text())['reply']['profile']
 nodes={};ancestors={}
 locations={n['id']:n['at'] for n in summary['nodeLocations']}
 def product(k):
  source=locations[k]['source']
  return source is not None and source['path'].lower().startswith(str(root/'studio').lower()+'\\')
 def visit(node,parents):
  assert node['id'] not in nodes
  nodes[node['id']]=node;ancestors[node['id']]=parents
  for child in node['children']:visit(child,parents+[node['id']])
 visit(profile['head'],[])
 assert set(locations)==set(nodes)
 for k,at in locations.items():assert at['generated']==nodes[k]['callFrame']
 assert summary['treeNodes']==len(nodes)
 assert len({r['id'] for r in summary['rows']})==len(summary['rows'])
 assert {r['id'] for r in summary['rows']}=={k for k,n in nodes.items() if n['selfSize']>0}
 groups={};kinds={'direct':0,'nearest-caller':0,'unattributed':0}
 for row in summary['rows']:
  node=nodes[row['id']]
  assert row['estimatedSelfBytes']==node['selfSize']
  assert row['self']['generated']==node['callFrame'] and row['parentIds']==ancestors[row['id']]
  if product(node['id']):owner_id=node['id'];kind='direct'
  else:
   owner_id=next((k for k in reversed(ancestors[node['id']]) if product(k)),None)
   kind='nearest-caller' if owner_id is not None else 'unattributed'
  assert row['ownerId']==owner_id and row['kind']==kind
  if owner_id is None:
   assert row['owner'] is None
   source='(no-product-source-ancestor)'
  else:
   assert row['owner']['generated']==nodes[owner_id]['callFrame']
   source=row['owner']['source']['path'] if row['owner']['source'] else row['owner']['generated']['url']
  values=groups.setdefault(source,{'direct':0,'nearest-caller':0,'unattributed':0})
  values[kind]+=node['selfSize'];kinds[kind]+=node['selfSize']
 assert {g['source'] for g in summary['byOwner']}==set(groups)
 for group in summary['byOwner']:
  values=groups[group['source']]
  assert group['directBytes']==values['direct'] and group['callerBytes']==values['nearest-caller']
  assert group['unattributedBytes']==values['unattributed'] and group['estimatedBytes']==sum(values.values())
 assert sum(kinds.values())==summary['estimatedBytes']==sum(n['selfSize'] for n in nodes.values())
 assert sum(c['estimatedBytes'] for c in summary['callsites'])==summary['estimatedBytes']
 assert summary['sampleWeightBytes']==sum(s['size'] for s in profile['samples'])
 assert summary['samples']==len(profile['samples'])==len({s['ordinal'] for s in profile['samples']})
 old_role=next(s for s in old['summaries'] if s['role']==role and s['cycle']==5)
 assert old_role['estimatedSelfBytes']==summary['estimatedBytes']
 rows.append(dict(role=role,treeNodes=len(nodes),positiveNodes=len(summary['rows']),estimatedBytes=summary['estimatedBytes'],partition=kinds))
bind(Path(__file__).resolve())
out=Path(tempfile.mkdtemp(prefix='product-caller-audit-',dir=path.parent.parent))
result=dict(status='PRODUCT_ANCESTOR_PARTITION_INTEGRITY_ONLY',qualification='NOT_RUN',profiles=rows,bindings=bindings,
            scope='Every raw self-allocation node is assigned once. Native roots remain unknown; nearest mapped product ancestor is context, not product causality, retained memory or RSS.')
(out/'result.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps({'result':str(out/'result.json'),'profiles':rows}))
