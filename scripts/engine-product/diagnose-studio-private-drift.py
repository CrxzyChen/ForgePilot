"""Locate v3 drift risk in existing boundaries; never grants qualification."""
import hashlib
import json
from pathlib import Path
from statistics import median
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/engine'))
from memory_profile_v3 import series_risk

directory = Path(sys.argv[1]).resolve()
paths = [directory / f'cycle-{i}.json' for i in range(39)]
cycles = [json.loads(p.read_text(encoding='utf8')) for p in paths]
policy_path = ROOT / 'docs/design/ENGINE-MEMORY-ACCEPTANCE-v3.json'
policy = json.loads(policy_path.read_text(encoding='utf8'))
budget = next(p['privateDriftBudgetPerWindow'] for p in policy['memoryEnvelopesMiB']
              if p['scope'] == 'Studio owned viewport process tree')
identity = lambda p: (p['pid'], p['birthFileTime100ns'])
cohort = {identity(p) for p in cycles[0]['afterCloseTree']['processes']}
for i, cycle in enumerate(cycles):
    assert cycle['cycle'] == i and cycle['completedFrames'] == 120
    tree = cycle['afterCloseTree']
    assert tree['status'] == 'MEASURED' and tree['uncertainAncestry'] == []
    assert {identity(p) for p in tree['processes']} == cohort
    assert tree['privateBytes'] == sum(p['privateBytes'] for p in tree['processes'])

def risk(points):
    values = [p['valueMiB'] for p in points]
    slopes = [(values[j] - values[i]) / (points[j]['cycle'] - points[i]['cycle'])
              for i in range(10) for j in range(i + 1, 10)]
    return series_risk(dict(samples=points, completeTenPoints=True, missingCycles=[],
                            medianGrowthMiB=median(values[-3:]) - median(values[:3]),
                            slopeMiBPerReopen=median(slopes)), 30)

groups = []
for dpi, offset in [(1, 11), (1.5, 9), (2, 10)]:
    rows = [c for c in cycles[9:] if c['liveTransitionDpi'] == dpi]
    assert [c['cycle'] for c in rows] == list(range(offset, 39, 3))
    aggregate = risk([dict(cycle=c['cycle'], valueMiB=c['afterCloseTree']['privateBytes'] / 1048576) for c in rows])
    owners = []
    for key in sorted(cohort):
        points = []
        for c in rows:
            p = next(p for p in c['afterCloseTree']['processes'] if identity(p) == key)
            points.append(dict(cycle=c['cycle'], valueMiB=p['privateBytes'] / 1048576))
        metric = next(p for p in rows[0]['afterClose'] if p['pid'] == key[0])
        owners.append(dict(pid=key[0], birth=key[1], role=metric['type'],
                           service=metric.get('serviceName'), samples=points, **risk(points)))
    indices = dict(treeEndpoint=aggregate['endpointMiB'], treeSlopeWindow=aggregate['slopeWindowMiB'],
                   positiveOwnerEndpoints=sum(p['endpointMiB'] for p in owners),
                   positiveOwnerSlopeWindows=sum(p['slopeWindowMiB'] for p in owners))
    groups.append(dict(dpi=dpi, indicesMiB=indices, riskIndicesAboveBudget=[k for k, v in indices.items() if v > budget],
                       owners=sorted(owners, key=lambda p: max(p['endpointMiB'], p['slopeWindowMiB']), reverse=True)))

base = ROOT / 'artifacts/engine-product/N08'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='boundary-drift-', dir=base))
paths += [Path(__file__), policy_path, ROOT / 'scripts/engine/memory_profile_v3.py']
result = dict(identity='engine-studio-boundary-drift-diagnostic/1', status='DIAGNOSTIC_ONLY',
              sourceDirectory=str(directory), cycles=39, warmup=9, measured=30, budgetMiB=budget, groups=groups,
              qualification='NOT_RUN', formalAdmission=False,
              missing=['100ms native timeline and complete peak', 'three independent qualifying parents', 'complete allocation ownership'],
              limitations=['These deterministic indices identify process-level risk, not a leak or an allocation-path cause.',
                           'No boundary was omitted, extended, pooled, restarted or replaced by a favorable sample.',
                           'An owner sum cannot be cancelled by another owner shrinking; indices are not simultaneous physical peaks.'],
              hashes={str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths})
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps(dict(out=str(out), status=result['status'], groups=[dict(dpi=g['dpi'], indicesMiB=g['indicesMiB'],
    owners=[dict(role=p['role'], service=p['service'], endpointMiB=p['endpointMiB'], slopeWindowMiB=p['slopeWindowMiB'])
            for p in g['owners'][:2]]) for g in groups])))
