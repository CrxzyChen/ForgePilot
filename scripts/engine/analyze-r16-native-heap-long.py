"""Resolve sampled live native allocation stacks, without inclusive-stack sums."""
import bisect
import hashlib
import io
import json
from pathlib import Path
import sys
import zipfile

root = Path(sys.argv[1]).resolve()
archive = Path(sys.argv[2]).resolve()
trace_path = root / 'native-memory-trace.json'
trace = json.loads(trace_path.read_text(encoding='utf8'))
dumps = json.loads((root / 'memory-dumps.json').read_text(encoding='utf8'))
assert len(dumps) == 30 and all(d['result']['success'] for d in dumps)
events = [e for e in trace['traceEvents'] if 'heaps_v2' in e.get('args', {}).get('dumps', {})]
guids = {d['result']['dumpGuid'] for d in dumps}
assert {e['id'] for e in events} == guids
required = set()
module_id = None
for event in events:
    data = event['args']['dumps']
    modules = data['process_mmaps']['vm_regions']
    electron = next(m for m in modules if m['mf'].lower().endswith('electron.exe'))
    if module_id is None:
        module_id = electron['id']
    assert electron['id'] == module_id and electron['df'] == 'electron.exe.pdb'
    start, end = int(electron['sa'], 16), int(electron['sa'], 16) + int(electron['sz'], 16)
    for entry in data['heaps_v2']['maps']['strings']:
        if entry['string'].startswith('pc:'):
            pc = int(entry['string'][3:], 16)
            if start <= pc < end:
                required.add(pc - start)

addresses = sorted(required)
symbols = {}
with zipfile.ZipFile(archive) as zipped:
    candidates = [n for n in zipped.namelist() if n.endswith('electron.exe.sym')]
    assert len(candidates) == 1, candidates
    member = candidates[0]
    with zipped.open(member) as raw:
        for number, line in enumerate(io.TextIOWrapper(raw, encoding='utf8'), 1):
            if number == 1:
                header = line.strip()
                assert header.split() == ['MODULE', 'windows', 'x86_64', module_id, 'electron.exe.pdb'], header
            if not line.startswith('FUNC '):
                continue
            payload = line.rstrip('\n')[7:] if line.startswith('FUNC m ') else line.rstrip('\n')[5:]
            address, size, parameter, name = payload.split(' ', 3)
            start, end = int(address, 16), int(address, 16) + int(size, 16)
            index = bisect.bisect_left(addresses, start)
            while index < len(addresses) and addresses[index] < end:
                rva = addresses[index]
                symbol = {'name': name, 'start': start, 'size': end - start, 'line': number, 'record': line.rstrip('\n')}
                # Multiple records may alias an address. Do not silently choose a different name.
                if rva in symbols:
                    assert symbols[rva] == symbol, (rva, symbols[rva], symbol)
                symbols[rva] = symbol
                index += 1
assert len(symbols) > 0

frames = {}
samples = []
for cycle, dump in enumerate(dumps):
    identity = {p['pid']: p for p in dump['tree']['processes']}
    roles = {p['pid']: p for p in dump['metrics']}
    by_pid = {}
    for event in events:
        if event['id'] != dump['result']['dumpGuid']:
            continue
        pid = event['pid']
        assert pid in identity and pid not in by_pid
        data = event['args']['dumps']; heap = data['heaps_v2']
        assert heap['version'] == 1
        strings = {r['id']: r['string'] for r in heap['maps']['strings']}
        nodes = {r['id']: r for r in heap['maps']['nodes']}
        types = {r['id']: strings[r['name_sid']] for r in heap['maps']['types']}
        assert len(strings) == len(heap['maps']['strings']) and len(nodes) == len(heap['maps']['nodes'])
        modules = data['process_mmaps']['vm_regions']
        def frame(value):
            if not value.startswith('pc:'):
                key = 'label:' + value
                frames[key] = {'raw': value, 'kind': 'label', 'name': value}
                return key
            pc = int(value[3:], 16)
            candidates = [m for m in modules if int(m['sa'], 16) <= pc < int(m['sa'], 16) + int(m['sz'], 16)]
            assert len(candidates) <= 1
            if not candidates:
                key = f'unmapped:{pid}:{value}'
                frames[key] = {'raw': value, 'kind': 'unmapped', 'name': value}
                return key
            module = candidates[0]; rva = pc - int(module['sa'], 16)
            key = f"{module['id']}:{rva:x}"
            label = module['mf'].replace('\\', '/').split('/')[-1]
            symbol = symbols.get(rva) if module['id'] == module_id else None
            row = {'kind': 'function' if symbol else 'module-offset', 'module': label, 'moduleId': module['id'], 'rva': rva,
                   'name': symbol['name'] if symbol else f'{label}+0x{rva:x}'}
            if symbol:
                row['symbol'] = symbol
            if key in frames:
                assert frames[key] == row
            frames[key] = row
            return key
        cache = {}
        def stack(node):
            if node in cache:
                return cache[node]
            original_node = node
            seen = set(); chain = []
            while node is not None:
                assert node not in seen; seen.add(node)
                row = nodes[node]; chain.append(frame(strings[row['name_sid']]))
                node = row.get('parent')
            cache[original_node] = chain
            return chain
        allocations = []
        for allocator, values in heap['allocators'].items():
            assert len({len(values[key]) for key in ['sizes', 'counts', 'types', 'nodes']}) == 1
            for index, (size, count, typ, node) in enumerate(zip(values['sizes'], values['counts'], values['types'], values['nodes'])):
                assert isinstance(size, int) and size >= 0 and isinstance(count, int) and count >= 0
                allocations.append({'allocator': allocator, 'index': index, 'node': node, 'type': types[typ],
                                    'estimatedBytes': size, 'estimatedCount': count, 'stack': stack(node)})
        role = roles.get(pid, {})
        by_pid[pid] = {'pid': pid, 'birth': identity[pid]['birthFileTime100ns'], 'role': role.get('type', 'unknown'),
                      'service': role.get('serviceName'), 'estimatedLiveBytes': sum(a['estimatedBytes'] for a in allocations),
                      'allocations': allocations, 'traceTimestamp': event['ts']}
    assert {'Browser', 'Tab', 'GPU'} <= {r['role'] for r in by_pid.values()}
    samples.append({'cycle': cycle + 1, 'guid': dump['result']['dumpGuid'], 'dpi': dump['geometry']['dpi'], 'processes': list(by_pid.values())})

comparisons = []
for a, b in [(0, 27), (1, 28), (2, 29)]:
    assert samples[a]['dpi'] == samples[b]['dpi']
    prior = {r['pid']: r for r in samples[a]['processes']}
    for current in samples[b]['processes']:
        before = prior[current['pid']]; assert before['birth'] == current['birth']
        def fold(row):
            groups = {}
            for allocation in row['allocations']:
                key = (allocation['allocator'], allocation['type'], tuple(allocation['stack']))
                groups[key] = groups.get(key, 0) + allocation['estimatedBytes']
            assert sum(groups.values()) == row['estimatedLiveBytes']
            return groups
        old, new = fold(before), fold(current)
        changes = [{'allocator': k[0], 'type': k[1], 'stack': list(k[2]), 'before': old.get(k, 0), 'after': new.get(k, 0), 'delta': new.get(k, 0) - old.get(k, 0)} for k in old.keys() | new.keys()]
        changes.sort(key=lambda r: r['delta'], reverse=True)
        comparisons.append({'fromCycle': a + 1, 'toCycle': b + 1, 'dpi': samples[a]['dpi'], 'pid': current['pid'], 'role': current['role'],
                            'beforeBytes': before['estimatedLiveBytes'], 'afterBytes': current['estimatedLiveBytes'], 'largestGrowth': changes[:20]})
inputs = [trace_path, root / 'memory-dumps.json', archive, Path(__file__)]
result = {'status': 'ANALYZED', 'qualification': 'NOT_RUN', 'scope': 'Sampled live native allocations. Disjoint allocation rows; no inclusive stack sum. Same-DPR pairs, no RSS/leak or exact-allocation claim. Module-offset/unmapped frames remain explicit.',
          'moduleId': module_id, 'symbolMember': member, 'symbolHeader': header, 'requestedAddresses': len(addresses), 'resolvedAddresses': len(symbols),
          'frames': frames, 'samples': samples, 'comparisons': comparisons,
          'hashes': {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs}}
destination = root / 'native-heap-analysis.json'; destination.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps({'path': str(destination), 'resolvedAddresses': len(symbols), 'requestedAddresses': len(addresses), 'processes': len(samples[0]['processes'])}))
