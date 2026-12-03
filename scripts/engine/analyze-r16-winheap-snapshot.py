"""Compare actual Windows heap allocation rows; never multiply stack ref counts."""
import bisect
from collections import Counter
from datetime import datetime
import hashlib
import io
import json
from pathlib import Path
import sys
import zipfile

root = Path(sys.argv[1]).resolve()
archive = Path(sys.argv[2]).resolve()
hashes = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    path = Path(path)
    hashes[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf-8-sig'))


export = read(root / 'heap-export/export.json')
for path, digest in export['hashes'].items():
    assert sha(path) == digest, path
    hashes[path] = digest
data = export['result']
assert data['lostEvents'] == data['lostBuffers'] == 0
assert not export['changedInputs']
capture = read(root / 'control/result.json')
assert capture['status'] == 'RECORDED_NOT_QUALIFIED' and capture['failure'] is None
assert capture['snapshots'] == [3, 30]
assert all(c['exitCode'] == 0 for c in capture['commands'])
snap_commands = [c for c in capture['commands'] if '-singlesnapshot' in c['command']]
assert len(snap_commands) == 2
snapshots = data['snapshots']
assert len(snapshots) == 2 and [s['Index'] for s in snapshots] == [1, 2]
target = capture['target']
stacks, maps, tables, rows_by_snapshot = {}, {}, [], []
electron_pdb = None
for snapshot, command, cycle in zip(snapshots, snap_commands, [3, 30]):
    assert snapshot['ProcessId'] == target['gpuPid'] and not snapshot['Is32Bit']
    assert snapshot['process']['ParentId'] == target['parentPid']
    assert '--type=gpu-process' in snapshot['process']['CommandLine']
    tree = read(root / ('control/target-snapshot-' + str(cycle) + '.json'))
    process = next(p for p in tree['processes'] if p['pid'] == target['gpuPid'])
    assert process['birthFileTime100ns'] == target['gpuBirth']
    utc_ns = int(datetime.fromisoformat(snapshot['timestampUtc']).timestamp() * 1e9)
    assert int(command['startedUnixNs']) - 2000 <= utc_ns <= int(command['endedUnixNs']) + 2000
    path = root / 'heap-export' / (snapshot['name'] + '.json-lines')
    hashes[str(path)] = sha(path)
    rows = [json.loads(line) for line in path.read_text(encoding='utf8').splitlines()]
    assert len(rows) == snapshot['allocationRows']
    assert len({(a['heap'], a['address']) for a in rows}) == len(rows)
    assert sum(a['bytes'] for a in rows) == snapshot['sizeSum']
    assert all(a['bytes'] > 0 and a['stack'] for a in rows)
    rows_by_snapshot.append(rows)
    images = snapshot['images']
    electron = next(m for m in images if m['Path'].lower().endswith('\\electron.exe'))
    identity = electron['pdb']['id'].upper() + format(electron['pdb']['Age'], 'X')
    assert electron_pdb in [None, identity]
    electron_pdb = identity
    counts = Counter()
    for allocation in rows:
        stack_id = allocation['traceStackId']
        stack = tuple(allocation['stack'])
        assert stack_id not in stacks or stacks[stack_id] == stack
        stacks[stack_id] = stack
        counts[stack_id] += allocation['bytes']
        for pc in stack:
            address = int(pc, 16)
            modules = [m for m in images if int(m['start'], 16) <= address < int(m['start'], 16) + m['size']]
            assert len(modules) <= 1, pc
            value = None if not modules else {
                'module': modules[0]['Path'].split('\\')[-1],
                'rva': address - int(modules[0]['start'], 16), 'pdb': modules[0]['pdb']
            }
            assert pc not in maps or maps[pc] == value
            maps[pc] = value
    tables.append(counts)

required = sorted({m['rva'] for m in maps.values() if m and m['module'].lower() == 'electron.exe'})
symbols = {}
with zipfile.ZipFile(archive) as zipped:
    members = [n for n in zipped.namelist() if n.endswith('/electron.exe.sym')]
    assert len(members) == 1
    with zipped.open(members[0]) as raw:
        for line_number, line in enumerate(io.TextIOWrapper(raw, encoding='utf8'), 1):
            if line_number == 1:
                assert line.split() == ['MODULE', 'windows', 'x86_64', electron_pdb, 'electron.exe.pdb']
            if not line.startswith('FUNC '):
                continue
            payload = line.rstrip('\n')[7:] if line.startswith('FUNC m ') else line.rstrip('\n')[5:]
            start, length, _, name = payload.split(' ', 3)
            start, length = int(start, 16), int(length, 16)
            index = bisect.bisect_left(required, start)
            while index < len(required) and required[index] < start + length:
                rva = required[index]
                symbol = {'name': name, 'start': start, 'length': length, 'line': line_number}
                assert rva not in symbols or symbols[rva] == symbol
                symbols[rva] = symbol
                index += 1
hashes[str(archive)] = sha(archive)
for pc, module in maps.items():
    if module and module['module'].lower() == 'electron.exe':
        module['symbol'] = symbols.get(module['rva'])

deltas = []
for stack_id in set(tables[0]) | set(tables[1]):
    before, after = tables[0][stack_id], tables[1][stack_id]
    deltas.append({'traceStackId': stack_id, 'beforeBytes': before, 'afterBytes': after,
                   'deltaBytes': after - before, 'stack': [{'pc': pc, 'mapped': maps[pc]} for pc in stacks[stack_id]]})
deltas.sort(key=lambda r: r['deltaBytes'], reverse=True)
assert sum(r['deltaBytes'] for r in deltas) == snapshots[1]['sizeSum'] - snapshots[0]['sizeSum']
hashes[str(Path(__file__).resolve())] = sha(__file__)
report = {'identity': 'r16-winheap-snapshot-comparison/1', 'status': 'COMPARED_NOT_QUALIFIED',
          'qualification': 'NOT_RUN', 'target': target, 'lostEvents': 0, 'lostBuffers': 0,
          'snapshots': [{k: v for k, v in s.items() if k not in ['images', 'process']} for s in snapshots],
          'netAllocationBytes': snapshots[1]['sizeSum'] - snapshots[0]['sizeSum'],
          'symbols': {'electronPdb': electron_pdb, 'requiredElectronAddresses': len(required),
                      'resolvedElectronAddresses': len(symbols), 'unmappedAddresses': sum(m is None for m in maps.values())},
          'deltas': deltas, 'hashes': hashes,
          'limits': 'Snapshots enumerate outstanding tracked Windows heap allocation addresses after PID enablement. SnapshotReferenceCount repeats stack reference information and is not a size multiplier. Allocation addresses can be reused; matching addresses are not proof of allocation lifetime. Allocation call stacks are not retaining-owner paths. Module load/unload timestamps may be unavailable. This separate instrumented run cannot be subtracted from prior RSS or equated to all process memory.'}
path = root / 'heap-comparison.json'
assert not path.exists()
path.write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'output': str(path), 'netBytes': report['netAllocationBytes'], 'symbols': report['symbols'],
                  'top': [{'stack': r['traceStackId'], 'delta': r['deltaBytes'],
                           'frames': [(f['mapped']['symbol']['name'] if f['mapped'] and f['mapped'].get('symbol') else
                                       (f['mapped']['module'] + '+' + hex(f['mapped']['rva']) if f['mapped'] else f['pc'])) for f in r['stack'][:12]]}
                          for r in deltas[:10]]}))
