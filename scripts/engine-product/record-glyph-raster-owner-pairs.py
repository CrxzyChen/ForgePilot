"""Record disjoint type observations and separate allocator views, not a sum."""
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


raw=ROOT/'artifacts/engine-product/N08/glyph-raster-owner-pairs-OOSGUO'
receipt_path,analysis_path=raw/'result.json',raw/'gpu-pairs-analysis.json'
receipt,analysis=read(receipt_path),read(analysis_path)
assert receipt['status']=='COLLECTED_DIAGNOSTIC' and receipt['completedCycles']==39 and receipt['workloadStatus']=='PASS'
assert receipt['changedInputs']==[] and not receipt.get('reconstructionFailure')
assert analysis['identity']=='glyph-raster-owner-pairs-analysis/1' and analysis['status']=='ANALYZED_DIAGNOSTIC'
hashes={**analysis['hashes'],str(receipt_path):sha(receipt_path),str(analysis_path):sha(analysis_path)}
for p,h in hashes.items():assert sha(p)==h,p
attribution=read(raw/'native-memory-attribution.json')
assert attribution['status']=='COLLECTED_DIAGNOSTIC' and attribution['forcedGc'] is False
method=read(raw/'method.json');assert method['assertions']==40 and method['cycles']==39
chosen={'blink::GridSizingTrackCollection','blink::GridLayoutTree','blink::GridItemData','blink::LogicalLineItems','blink::LayoutResult',
    'HTMLCanvasElement','CanvasRenderingContext2D','OffscreenCanvas','OffscreenCanvasRenderingContext2D','EventListener'}
rows=[]
for sample,observation in zip(analysis['samples'],attribution['rows'],strict=True):
    assert sample['cycle']==observation['cycle'] and sample['phase']==observation['phase'] and sample['dpi']==2
    roles={}
    for role in ['Browser','Tab','GPU']:
        owned=sample['roles'][role];nodes={n['name']:n for n in owned['allocators']}
        names=['blink_gc','blink_objects','malloc','malloc/allocated_objects','malloc/partitions/allocator','malloc/partitions/<unspecified>','partition_alloc','skia','v8','cc','gpu','shared_memory']
        roles[role]=dict(pid=owned['pid'],birth=owned['birth'],privateMiB=owned['nativeBoundaryPrivateMiB'],
            allocatorViews={name:nodes[name]['bytes'] for name in names if name in nodes})
    trace=read(sample['trace']);types={};seen=set()
    for event in trace['traceEvents']:
        if event.get('pid')!=roles['Tab']['pid']:continue
        for name,node in event.get('args',{}).get('dumps',{}).get('allocators',{}).items():
            matched=re.search(r'/pages/page_[^/]+/types/(.+) \(0x[0-9a-f]+\)$',name)
            if not matched or matched[1] not in chosen:continue
            assert name not in seen;seen.add(name)
            attrs=node['attrs'];size,count=attrs['allocated_objects_size'],attrs['object_count']
            assert size['units']=='bytes' and count['units']=='objects'
            value=types.setdefault(matched[1],dict(allocatedBytes=0,objectCount=0,disjointPageTypeNodes=0))
            value['allocatedBytes']+=int(size['value'],16);value['objectCount']+=int(count['value'],16);value['disjointPageTypeNodes']+=1
    rows.append(dict(cycle=sample['cycle'],phase=sample['phase'],dpi=2,dom=observation['dom'],runtimeHeap=observation['heap'],
        tileAccounting=sample['tileAccounting']['bytes'],imageGroups=[{k:g[k] for k in ['usage','backingType','childDebugLabels','count','sizeBytes']} for g in sample['gpuImageGroups']],
        roles=roles,selectedBlinkPageTypes=types))
assert len(rows)==6
closed=[r for r in rows if r['phase']=='after-close']
assert [r['cycle'] for r in closed]==[7,19,37]
assert all(not any(any(label.startswith('CanvasResourceRaster') for label in g['childDebugLabels']) for g in r['imageGroups']) for r in closed)
first,last=closed[0],closed[-1]
endpoints=dict(gpuPrivateMiB=last['roles']['GPU']['privateMiB']-first['roles']['GPU']['privateMiB'],
    tabPrivateMiB=last['roles']['Tab']['privateMiB']-first['roles']['Tab']['privateMiB'],
    gpuMallocViewBytes=last['roles']['GPU']['allocatorViews']['malloc']['size']-first['roles']['GPU']['allocatorViews']['malloc']['size'],
    gpuAllocatedObjectsViewBytes=last['roles']['GPU']['allocatorViews']['malloc/allocated_objects']['size']-first['roles']['GPU']['allocatorViews']['malloc/allocated_objects']['size'],
    tileFreeBytes=last['tileAccounting']['free_size']-first['tileAccounting']['free_size'],
    tileInUseBytes=last['tileAccounting']['inUse']-first['tileAccounting']['inUse'],
    gridSizingTrackBytes=last['selectedBlinkPageTypes']['blink::GridSizingTrackCollection']['allocatedBytes']-first['selectedBlinkPageTypes']['blink::GridSizingTrackCollection']['allocatedBytes'])
owner=ROOT/'artifacts/engine-product/N08/studio-owner-failure-tbadmu0o/result.json'
preparation=ROOT/'artifacts/engine-product/N08/glyph-raster-owner-pairs-wrapper-ldct3ac4/process.json'
contract=ROOT/'docs/development/contracts/N08-GLYPH-RASTER-OWNER-PAIRS.json'
for p in [Path(__file__).resolve(),owner,preparation,contract]:hashes[str(p)]=sha(p)
out=Path(tempfile.mkdtemp(prefix='glyph-raster-owner-progress-',dir=ROOT/'artifacts/engine-product/N08'))/'result.json'
result=dict(identity='glyph-raster-owner-progress/1',status='COMPLETE_DIAGNOSTIC_NUMERIC_PENDING',qualification='NOT_RUN',
    collection=str(receipt_path),analysis=str(analysis_path),numericOwnerFailure=str(owner),cycles=39,frames=4680,originalAssertions=40,
    rows=rows,afterCloseEndpointViews=endpoints,preservedPreparationFailure=str(preparation),hashes=hashes,
    limitations=['Rows contain distinct overlapping allocator views; do not add them to each other or to OS private commit.',
        'Selected Blink page/type rows are disjoint observations for the listed types, not a complete native census. Missing types remain absent.',
        'DOM and HTML canvas counts are stable, while layout-object counts and listener counts vary with natural GC; this does not establish a monotonic DOM leak.',
        'Released canvas images are absent after Stop, tile in-use bytes are stable and free tile cache grows. Other GPU malloc views also grow, without exact call-stack attribution.',
        'Tracing changes timing/allocation. Original untraced matrix remains FAIL; no numeric retry, GC, purge or extra idle. Actual listening remains deferred.'])
out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=ROOT/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-01')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence']=list(dict.fromkeys(task['evidence']+[out.relative_to(ROOT).as_posix(),owner.relative_to(ROOT).as_posix(),contract.relative_to(ROOT).as_posix()]))
task['implementation']['completed'].append('当前字形候选的 DPI2 原 39 生命周期/4680 帧/40 断言配对诊断完成，六转储与 PID/birth/图别名核验通过。停止后 CanvasResourceRaster 均消失，DOM 1478 节点及 HTMLCanvasElement 47 个保持一致；末段 GridSizingTrackCollection 的 488→1274 个观察对象及 GPU malloc/瓦片空闲缓存增长已单独记录，未相加为 OS 私有提交，也未据此宣称 DOM 泄漏或资格通过。')
task['implementation']['remaining'].append('继续按 '+out.relative_to(ROOT).as_posix()+' 的网格布局对象和 GPU 分配/空闲瓦片证据定位；DPI2 原失败仍有效，不能靠重复同一候选的数值窗口或推断某个遗忘释放修复结案。')
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'],endpoints=endpoints)))
