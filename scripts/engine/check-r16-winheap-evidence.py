"""Audit the recorded workload and exclusive whole-stack attribution groups."""
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys
import uuid

root = Path(sys.argv[1]).resolve()
bindings = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    path = Path(path)
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf-8-sig'))


request = read(root / 'request.json')
for path, digest in request['hashes'].items():
    assert sha(path) == digest, path
    bindings[path] = digest
specialization = read(root / 'specialization.json')
probe = Path(specialization['candidate']).read_text(encoding='utf8')
for edit in reversed(specialization['edits']):
    assert probe.count(edit['after']) == 1
    probe = probe.replace(edit['after'], edit['before'])
assert probe == Path(specialization['original']).read_text(encoding='utf8')
receipt = read(root / 'capture-result.json')
assert receipt['status'] == 'CAPTURED_NOT_QUALIFIED'
workload = read(root / 'workbench-result.json')
assert workload['status'] == 'PASS' and not workload.get('failure')
assert not workload['errors'] and not workload['consoleErrors']
cycles = read(root / 'cycles.json')
assert len(cycles) == 30
for i, cycle in enumerate(cycles):
    assert cycle['cycle'] == i and cycle['completedFrames'] == len(cycle['frames']) == 120
    assert len({f['captureSha256'] for f in cycle['frames']}) == 120
    assert cycle['committedTicks'] >= 120
    ready, closed = cycle['audioReady'], cycle['audioClosed']
    assert ready['resourceRequests'] == 4 * (i + 1) and ready['wavHashes'] == 8 * (i + 1)
    assert ready['decodes'] == 4
    assert closed['starts'] == closed['stops'] == 32 * (i + 1) and not closed['contexts']
    before = {(p['pid'], p['birthFileTime100ns']) for p in cycle['beforeCloseTree']['processes'] if p['name'].lower() in ['game-runtime.exe', 'ui-runtime-v2.exe']}
    after = {(p['pid'], p['birthFileTime100ns']) for p in cycle['afterCloseTree']['processes']}
    assert before and before.isdisjoint(after)
capture = read(root / 'control/result.json')
assert capture['status'] == 'RECORDED_NOT_QUALIFIED' and capture['failure'] is None
assert capture['snapshots'] == [3, 30] and all(c['exitCode'] == 0 for c in capture['commands'])
assert 'WPR is not recording' in capture['commands'][-1]['stdout']
assert any('disable' in c['command'] for c in capture['commands'])
comparison = read(root / 'heap-comparison.json')
for path, digest in comparison['hashes'].items():
    assert sha(path) == digest, path
    bindings[path] = digest
assert comparison['target'] == capture['target']
assert comparison['lostEvents'] == comparison['lostBuffers'] == 0
assert comparison['symbols']['requiredElectronAddresses'] == comparison['symbols']['resolvedElectronAddresses']
assert comparison['symbols']['unmappedAddresses'] == 0

groups = {name: {'beforeBytes': 0, 'afterBytes': 0, 'deltaBytes': 0, 'stackCount': 0} for name in ['nvidia-driver-only', 'electron-present', 'other']}
for row in comparison['deltas']:
    modules = {frame['mapped']['module'].lower() for frame in row['stack']}
    nonsystem = modules - {'ntdll.dll', 'kernel32.dll', 'kernelbase.dll', 'ucrtbase.dll'}
    name = 'nvidia-driver-only' if nonsystem == {'nvwgf2umx.dll'} else 'electron-present' if 'electron.exe' in modules else 'other'
    for key in ['beforeBytes', 'afterBytes', 'deltaBytes']:
        groups[name][key] += row[key]
    groups[name]['stackCount'] += 1
assert sum(g['deltaBytes'] for g in groups.values()) == comparison['netAllocationBytes']

modules = read(root / 'gpu-modules-mid-workload.json')
assert modules['pid'] == capture['target']['gpuPid'] and modules['birth'] == capture['target']['gpuBirth']
driver = next(m for m in modules['modules'] if m['name'].lower() == 'nvwgf2umx.dll')
driver_path = Path(driver['path'])
image = driver_path.read_bytes()
bindings[str(driver_path)] = sha(driver_path)
pe = struct.unpack_from('<I', image, 0x3c)[0]
assert image[pe:pe+4] == b'PE\0\0'
section_count, optional_size = struct.unpack_from('<H', image, pe+6)[0], struct.unpack_from('<H', image, pe+20)[0]
optional = pe + 24
assert struct.unpack_from('<H', image, optional)[0] == 0x20b
rva, length = struct.unpack_from('<II', image, optional + 112 + 6 * 8)
sections = []
for i in range(section_count):
    offset = optional + optional_size + 40 * i
    virtual_size, address, raw_size, raw_offset = struct.unpack_from('<IIII', image, offset+8)
    sections.append((address, address + max(virtual_size, raw_size), raw_offset))
matches = [(a, end, raw) for a, end, raw in sections if a <= rva < end]
assert len(matches) == 1
a, _, raw = matches[0]
debug_offset = raw + rva - a
codeviews = []
for i in range(length // 28):
    offset = debug_offset + i * 28
    kind, size, _, pointer = struct.unpack_from('<IIII', image, offset + 12)
    if kind == 2 and image[pointer:pointer+4] == b'RSDS':
        codeviews.append({'id': uuid.UUID(bytes_le=image[pointer+4:pointer+20]).hex,
                          'Age': struct.unpack_from('<I', image, pointer+20)[0]})
export = read(root / 'heap-export/export.json')
trace_driver = next(m for m in export['result']['snapshots'][0]['images'] if m['Path'].lower().endswith('\\nvwgf2umx.dll'))
assert len(codeviews) == 1 and all(codeviews[0][k] == trace_driver['pdb'][k] for k in ['id', 'Age'])
header_run = subprocess.run([sys.executable, '-X', 'utf8', 'scripts/engine/probe-r16-etl-header.py', str(root / 'control/gpu-heap.etl')], capture_output=True, text=True)
assert header_run.returncode == 0, header_run.stderr
header = json.loads(header_run.stdout)
assert header['header']['eventsLost'] == header['header']['buffersLost'] == 0
assert header['closeTraceStatus'] == 0
bindings[str(Path(__file__).resolve())] = sha(__file__)
report = {'identity': 'r16-winheap-evidence-audit/1', 'status': 'PASS', 'qualification': 'NOT_RUN',
          'cases': [{'id': name, 'status': 'PASS'} for name in [
              'current-hashes-original-probe-reversal-and-full-workload',
              'named-snapshots-owned-pid-birth-cleanup-and-loss-free-decode',
              'disjoint-stack-groups-and-local-driver-pdb-identity']],
          'cycles': len(cycles), 'frames': sum(c['completedFrames'] for c in cycles),
          'ticks': sum(c['committedTicks'] for c in cycles), 'audioPairs': cycles[-1]['audioClosed']['starts'],
          'resourceLoads': cycles[-1]['audioReady']['resourceRequests'], 'wavHashes': cycles[-1]['audioReady']['wavHashes'],
          'nativeDecodes': cycles[-1]['audioReady']['decodes'], 'stackGroups': groups,
          'nvidiaShareOfNetTrackedGrowth': groups['nvidia-driver-only']['deltaBytes'] / comparison['netAllocationBytes'],
          'driver': {**driver, 'codeView': codeviews[0], 'sha256': bindings[str(driver_path)]}, 'header': header,
          'hashes': bindings,
          'limits': 'PASS validates this diagnostic evidence only. Driver-only means every non-system module in those complete exported stacks is nvwgf2umx.dll; it does not establish a driver bug, leak instead of caching, retaining owners or the initiating application operation. Driver private functions unresolved. No subtraction from prior RSS, no product/backend/driver change and no formal acceptance promotion.'}
out = root / 'evidence-audit.json'
assert not out.exists()
out.write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'output': str(out), 'status': report['status'], 'bindings': len(bindings),
                  'groups': groups, 'driverVersion': driver['version'], 'ticks': report['ticks']}))
