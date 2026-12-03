"""Analyze both failed control owners without treating diagnostic counters as qualification."""
from collections import defaultdict
import hashlib
import json
from pathlib import Path
from statistics import median
import sys

inputs = {}


def read(path):
    path = Path(path).resolve()
    data = path.read_bytes(); inputs[str(path)] = hashlib.sha256(data).hexdigest()
    return json.loads(data)


def jsonlines(path):
    path = Path(path).resolve()
    data = path.read_bytes(); inputs[str(path)] = hashlib.sha256(data).hexdigest()
    return [json.loads(line) for line in data.splitlines()]


record_path = Path(sys.argv[1]).resolve()
record = read(record_path)
assert record['identity'] == 'engine-control-memory-attribution/1'
assert record['status'] == 'RECORDED_DIAGNOSTIC' and not record['changedInputs']
for path, expected in (record['hashes'] | record['artifactHashes']).items():
    assert hashlib.sha256(Path(path).read_bytes()).hexdigest() == expected, path
assert len(record['collectors']) == 1 and len(record['diagnostics']) == 2
collector_path = Path(record['collectors'][0]['path'])
collector = read(collector_path)
actor = read(collector['actorReceipt']['path'])
assert actor['status'] == 'PASS' and len(actor['cases']) == 4
assert actor['failures'] == actor['skips'] == actor['changedInputs'] == []
events = jsonlines(collector_path.parent/'memory-window-events.jsonl')
owners = []
for diagnostic in record['diagnostics']:
    preset = Path(diagnostic['project']).parent.name
    assert preset in ['2d', '3d'] and diagnostic['status'] == 'RECORDED_DIAGNOSTIC'
    native = [c for c in collector['controls'] if c['pid'] == diagnostic['pid']]
    assert len(native) == 1
    root = Path(diagnostic['profiles'][0]['path']).parent
    rows = jsonlines(root/'counters.jsonl')
    assert [r['sequence'] for r in rows] == list(range(diagnostic['rows']))
    assert all(r['pid'] == diagnostic['pid'] for r in rows) and rows[-1]['kind'] == 'final'
    groups = []
    for index, event in enumerate(events):
        if event['preset'] != preset or event['boundary'] != 'begin':
            continue
        end = events[index+1]
        assert end['boundary'] == 'end'
        assert all(end[key] == event[key] for key in ['preset', 'phase', 'direction', 'block'])
        samples = [r for r in rows if event['afterUnixMs']+1 <= r['unixMs'] < end['beforeUnixMs']]
        assert samples, (preset, event)
        periodic = [r for r in samples if r['kind'] == 'periodic']
        assert periodic, (preset, event, 'No periodic observations')
        groups.append(dict(phase=event['phase'], direction=event['direction'], block=event['block'],
            periodicSamples=len(periodic), medianMiB={key: median(r['memory'][key] for r in periodic)/1048576
                for key in ['rss', 'heapTotal', 'heapUsed', 'external', 'arrayBuffers']},
            spaces=[dict(name=space['space_name'], usedMiB=median(next(s['space_used_size'] for s in r['spaces']
                if s['space_name'] == space['space_name']) for r in periodic)/1048576,
                sizeMiB=median(next(s['space_size'] for s in r['spaces'] if s['space_name'] == space['space_name']) for r in periodic)/1048576)
                for space in periodic[0]['spaces']],
            gcNotifications=[r['gc'] for r in samples if r['kind'] == 'gc-notification']))
    assert len(groups) == 8
    assert len([g for g in groups if g['phase'] == 'measured' and g['direction'] == 'forward']) == 3
    profiles = []
    for ref in diagnostic['profiles']:
        report = read(ref['path']); sites = defaultdict(int); stacks = []

        def visit(node, parents):
            frame = node['callFrame']; chain = parents+[frame]; size = node['selfSize']
            assert size >= 0
            if size:
                owner = next((f for f in reversed(chain) if '/studio/' in f.get('url', '').replace('\\', '/')), None)
                chosen = owner or frame
                sites[(chosen.get('url', ''), chosen['functionName'], chosen['lineNumber']+1)] += size
                stacks.append(dict(estimatedBytes=size, frames=chain))
            for child in node.get('children', []):
                visit(child, chain)

        visit(report['profile']['head'], [])
        profiles.append(dict(label=ref['label'], path=ref['path'], estimatedMiB=sum(sites.values())/1048576,
            sites=[dict(url=k[0], function=k[1], line=k[2], estimatedMiB=value/1048576)
                for k, value in sorted(sites.items(), key=lambda pair: pair[1], reverse=True)],
            stacks=sorted(stacks, key=lambda row: row['estimatedBytes'], reverse=True)))
    for direction in ['forward', 'restore']:
        labels = [p['label'] for p in profiles if p['label'].get('direction') == direction]
        assert [(p['boundary'], p['block']) for p in labels] == [('begin', 0), ('end', 0), ('end', 1), ('end', 2)]
    owners.append(dict(preset=preset, pid=diagnostic['pid'], birth=native[0]['birth'], groups=groups,
        profiles=profiles, boundaryLagMs=[r['observedLagMs'] for r in rows if r['kind'] == 'observed-group-boundary']))
assert {o['preset'] for o in owners} == {'2d', '3d'}
inputs[str(Path(__file__).resolve())] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
result = dict(identity='engine-control-memory-attribution-analysis/1', status='ANALYZED', qualification='NOT_RUN',
    scope='Occupied heap is not exact reachable memory; sampled sites are estimates. Natural GC and all periodic group samples retained. No forced collection or subtraction of observer bytes. Original workload functional assertions remain separate from numerical failure and performance qualification.',
    owners=owners, nativeCoverage=collector['coverage'], originalFunctionalCases=4, hashes=inputs)
output = record_path.parent/'analysis.json'
output.write_text(json.dumps(result, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(output=str(output), owners=[dict(preset=o['preset'], groups=o['groups'],
    profiles=[dict(label=p['label'], estimatedMiB=p['estimatedMiB'], sites=p['sites'][:5]) for p in o['profiles']]) for o in owners])))
