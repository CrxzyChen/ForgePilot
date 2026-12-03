"""Review independent native dumps without summing overlapping allocator views."""
import hashlib
import json
from pathlib import Path
import re
import sys

read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


receipt_path = Path(sys.argv[1]).resolve()
receipt = read(receipt_path)
assert receipt['identity'] == 'studio-gpu-allocation-attribution/1'
assert receipt['status'] == 'COLLECTED_DIAGNOSTIC' and receipt['workloadStatus'] == 'PASS'
assert receipt['completedCycles'] == 39 and receipt['changedInputs'] == []
hashes = {**receipt['hashes'], **receipt['artifactHashes']}
for p, expected in hashes.items():
    assert sha(p) == expected, p
root = receipt_path.parent
attribution = read(receipt['attribution'])
assert attribution['status'] == 'COLLECTED_DIAGNOSTIC' and attribution['forcedGc'] is False
assert attribution['selected'] == [6, 7, 8, 18, 19, 20, 36, 37, 38]
assert [r['cycle'] for r in attribution['rows']] == attribution['selected']
cycles_path = root / 'cycles.json'
cycles = read(cycles_path)
assert len(cycles) == 39 and sum(c['completedFrames'] for c in cycles) == 4680
samples, identities = [], {}
for row in attribution['rows']:
    cycle = cycles[row['cycle']]
    assert row['status'] == 'SEALED' and row['dump']['success'] is True and row['forcedGc'] is False
    assert row['requestBefore'] <= row['requestAfter'] <= row['completed']
    assert not row['seal'].get('dataLossOccurred')
    assert row['geometry']['dpi'] == cycle['liveTransitionDpi']
    trace_path = root / ('native-memory-' + str(row['cycle']) + '-trace.json')
    assert trace_path.stat().st_size == row['bytes'] <= attribution['limits']['traceBytes']
    trace = read(trace_path)
    events = [e for e in trace['traceEvents'] if 'allocators' in e.get('args', {}).get('dumps', {})]
    groups = {(e['ts'], e['id']) for e in events}
    assert len(groups) == 1, 'Each sealed trace must contain exactly one explicit dump group'
    nodes, edges, names = [], {}, set()
    for event in events:
        data = event['args']['dumps']
        for edge in data.get('allocators_graph', []):
            edges.setdefault(edge['source'], set()).add(edge['target'])
        for name, value in data['allocators'].items():
            identity = (event['pid'], name)
            assert identity not in names
            names.add(identity)
            attrs = value.get('attrs', {})
            nodes.append(dict(pid=event['pid'], name=name, guid=value.get('guid'),
                bytes={k: int(v['value'], 16) for k, v in attrs.items() if v.get('type') == 'scalar' and v.get('units') == 'bytes'},
                strings={k: v['value'] for k, v in attrs.items() if v.get('type') == 'string'}))
    global_guids = {n['guid'] for n in nodes if n['name'].startswith('global/')}

    def globals_for(guid):
        seen, pending = set(), [guid]
        while pending:
            current = pending.pop()
            if current in seen:
                continue
            seen.add(current)
            pending.extend(edges.get(current, set()))
        return seen & global_guids

    roles = {}
    for role in ['Browser', 'Tab', 'GPU']:
        owners = [m for m in row['metrics'] if m['type'] == role]
        assert len(owners) == 1
        pid = owners[0]['pid']
        native = [p for p in cycle['afterCloseTree']['processes'] if p['pid'] == pid]
        assert len(native) == 1 and native[0]['status'] == 'MEASURED'
        identity = (pid, native[0]['birthFileTime100ns'])
        if role in identities:
            assert identities[role] == identity, 'Persistent allocator owner changed'
        identities[role] = identity
        owned = [n for n in nodes if n['pid'] == pid]
        assert owned, 'Required allocator provider missing: ' + role
        roles[role] = dict(pid=pid, birth=identity[1], nativeBoundaryPrivateMiB=native[0]['privateBytes'] / 1048576,
            nativeBoundaryRssMiB=native[0]['rssBytes'] / 1048576, allocators=owned)
    tiles = [n for n in roles['Tab']['allocators'] if re.fullmatch(r'cc/tile_memory/provider_[^/]+/resource_\d+', n['name'])]
    images = [n for n in roles['GPU']['allocators'] if re.fullmatch(r'gpu/shared_images/client_[^/]+/mailbox_[^/]+', n['name'])]
    tile_accounting = None
    if tiles:
        for tile in tiles:
            values = tile['bytes']
            assert values['free_size'] in [0, values['size']] and values['busy_size'] in [0, values['size']]
            assert values['free_size'] + values['busy_size'] <= values['size']
            matches = [image for image in images if globals_for(tile['guid']) & globals_for(image['guid'])]
            assert len(matches) <= 1, 'Ambiguous tile/GPU alias'
            tile['gpuAlias'] = matches[0]['name'] if matches else None
            if matches:
                assert matches[0]['bytes']['size'] == values['size']
        totals = {k: sum(tile['bytes'][k] for tile in tiles) for k in ['size', 'free_size', 'busy_size']}
        totals['inUse'] = totals['size'] - totals['free_size'] - totals['busy_size']
        aggregate = [n for n in roles['Tab']['allocators'] if n['name'] == 'cc/tile_memory']
        assert len(aggregate) == 1 and aggregate[0]['bytes']['size'] == totals['size']
        tile_accounting = dict(bytes=totals, count=len(tiles), mapped=sum(t['gpuAlias'] is not None for t in tiles),
            unmapped=[t['name'] for t in tiles if t['gpuAlias'] is None])
    samples.append(dict(cycle=row['cycle'], dpi=row['geometry']['dpi'], geometry=row['geometry'], roles=roles,
        requestGuid=row['dump']['dumpGuid'], exportedGroup=list(next(iter(groups))), trace=str(trace_path),
        requestMs=row['requestAfter'] - row['requestBefore'], tileAccounting=tile_accounting,
        gpuImageCount=len(images), gpuImages=images,
        ownersWithoutAllocatorData=[m for m in row['metrics'] if not any(n['pid'] == m['pid'] for n in nodes)],
        unclassifiedTracePids=sorted({n['pid'] for n in nodes} - {m['pid'] for m in row['metrics']})))

comparisons = []
for dpi in [1, 1.5, 2]:
    selected = [sample for sample in samples if sample['dpi'] == dpi]
    assert len(selected) == 3
    for role in ['Browser', 'Tab', 'GPU']:
        before, after = selected[0]['roles'][role], selected[-1]['roles'][role]
        first = {n['name']: n for n in before['allocators']}
        last = {n['name']: n for n in after['allocators']}
        changes = []
        for name in sorted(first.keys() | last.keys()):
            a, b = first.get(name), last.get(name)
            left, right = (a or {}).get('bytes', {}).get('size'), (b or {}).get('bytes', {}).get('size')
            changes.append(dict(name=name, before=a, after=b, sizeDeltaBytes=right-left if left is not None and right is not None else None))
        changes.sort(key=lambda c: c['sizeDeltaBytes'] if c['sizeDeltaBytes'] is not None else -float('inf'), reverse=True)
        comparisons.append(dict(dpi=dpi, role=role, cycles=[s['cycle'] for s in selected],
            privateBoundaryMiB=[s['roles'][role]['nativeBoundaryPrivateMiB'] for s in selected], changes=changes))
for p in [Path(__file__).resolve(), receipt_path, cycles_path]:
    hashes[str(p)] = sha(p)
result = dict(identity='studio-gpu-allocation-analysis/1', status='ANALYZED_DIAGNOSTIC', qualification='NOT_RUN',
    samples=samples, comparisons=comparisons, hashes=hashes,
    association='One explicit dump in each separately sealed trace. Requested GUID and exported group ID retained independently; no clock-nearest or ordinal matching across multiple dumps.',
    limitations=['Allocator hierarchy and shared-image aliases overlap; do not add their sizes or equate them to OS private commit.',
        'Native close samples precede diagnostic dumps; this is adjacent owner evidence, not an atomic allocator decomposition.',
        'Unexposed providers, missing nodes/sizes and unmapped aliases remain explicit, never synthetic zero.',
        'Tracing changes allocation and timing. This diagnostic cannot qualify the candidate or erase the failed matrix.'])
output = root / 'gpu-allocation-analysis.json'
output.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(output=str(output), status=result['status'], gpu=[dict(dpi=c['dpi'], privateBoundaryMiB=c['privateBoundaryMiB'],
    largest=[dict(name=x['name'], delta=x['sizeDeltaBytes']) for x in c['changes'][:8]]) for c in comparisons if c['role'] == 'GPU'])))
